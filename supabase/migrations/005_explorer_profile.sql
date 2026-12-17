-- Apply once, after 004_password_reset.sql. Existing scores and XP are preserved.
begin;

alter table public.profiles
  add column avatar_id text not null default 'alchemist' check (avatar_id in
    ('alchemist','astronaut','robot','slime','cat_scientist','dino_fossil','tesla_mage','cosmic_dragon')),
  add column games_played int not null default 0 check (games_played >= 0),
  add column total_correct int not null default 0 check (total_correct >= 0),
  add column total_answered int not null default 0 check (total_answered >= total_correct);

alter table public.room_players
  add column avatar_id text not null default 'alchemist',
  add column final_rank int check (final_rank > 0),
  add column xp_awarded int check (xp_awarded >= 0);

alter table public.game_rooms add column finished_at timestamptz;

-- Before this migration only Gold Quest had an end timestamp. Preserve earlier
-- standings (including the old join-time tie break) and attempts without
-- retroactively paying XP or inventing a finish time for old classic rooms.
update public.room_players rp set avatar_id = 'slime'
  from auth.users u where u.id = rp.player_id and u.is_anonymous;

with attempts as (
  select s.room_id, s.player_id,
    count(*) filter (where s.is_correct) as correct, count(*) filter (where not s.is_correct) as wrong
  from public.submissions s join public.game_rooms r on r.id = s.room_id
  where r.status = 'finished' and r.game_mode = 'classic'
  group by s.room_id, s.player_id
)
update public.room_players rp set correct_count = a.correct, wrong_count = a.wrong
from attempts a where a.room_id = rp.room_id and a.player_id = rp.player_id;

with legacy as (
  select rp.room_id, rp.player_id, rank() over (partition by rp.room_id
    order by case when r.game_mode = 'gold_quest' then rp.gold else rp.score end desc,
             rp.joined_at, rp.player_id) as place
  from public.room_players rp join public.game_rooms r on r.id = rp.room_id
  where r.status = 'finished' and rp.kicked_at is null
)
update public.room_players rp set final_rank = l.place from legacy l
where rp.room_id = l.room_id and rp.player_id = l.player_id;

with totals as (
  select player_id, count(*) as played, sum(correct_count) as correct,
    sum(correct_count + wrong_count) as answered
  from public.room_players where final_rank is not null group by player_id
)
update public.profiles p set games_played = t.played, total_correct = t.correct, total_answered = t.answered
from totals t join auth.users u on u.id = t.player_id
where p.id = t.player_id and p.role = 'student' and p.approval_status = 'approved'
  and u.is_anonymous is not true;

create function quiz_private.snapshot_avatar()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  select case when u.is_anonymous then 'slime' else p.avatar_id end into new.avatar_id
    from public.profiles p join auth.users u on u.id = p.id where p.id = new.player_id;
  return new;
end;
$$;
create trigger snapshot_avatar before insert on public.room_players
for each row execute function quiz_private.snapshot_avatar();

create function quiz_private.record_finish_time()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.finished_at := least(clock_timestamp(), new.ends_at);
  return new;
end;
$$;
create trigger record_finish_time before update of status on public.game_rooms
for each row when (new.status = 'finished' and old.status <> 'finished')
execute function quiz_private.record_finish_time();

-- Finish now writes both game and profile rows. Use room -> profile -> player
-- lock order on entry and submission too, including last-second Gold actions.
create or replace function public.join_room(p_pin text, p_nickname text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  label text;
begin
  perform 1 from public.game_rooms where pin = p_pin for share;
  label := quiz_private.approved_player_name();
  return quiz_private.join_room(p_pin, coalesce(label, p_nickname));
end;
$$;

create or replace function public.submit_answer(p_room_id uuid, p_question_id uuid, p_selected_index int)
returns table (is_correct boolean, points int, score int, streak int)
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.game_rooms where id = p_room_id for update;
  perform quiz_private.approved_player_name();
  perform quiz_private.require_classic(p_room_id);
  return query select * from quiz_private.submit_answer(p_room_id,p_question_id,p_selected_index);
end;
$$;

create or replace function quiz_private.lock_gold_player(p_room_id uuid, p_resume boolean)
returns public.game_rooms language plpgsql security invoker set search_path = ''
as $$
declare
  room public.game_rooms;
begin
  -- Keep the original approval/password errors for denied players. For a
  -- member, lock_gold_room rechecks membership and may finish an expired game.
  -- Let that finish lock the whole roster in order before locking the caller.
  if not quiz_private.is_player(p_room_id) then
    perform quiz_private.approved_player_name();
    raise exception 'not_a_player';
  end if;
  room := quiz_private.lock_gold_room(p_room_id,p_resume);
  perform quiz_private.approved_player_name();
  return room;
end;
$$;

create function quiz_private.award_xp_on_room_finish()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- Always lock overlapping class rosters in the same order.
  perform p.id from public.profiles p
    join public.room_players rp on rp.player_id = p.id
    where rp.room_id = new.id and rp.kicked_at is null
    order by p.id for no key update of p;

  -- Classic games store answers individually. Gold uses its own live counters
  -- and balance. The unique player_id is the player key within this room.
  with attempts as (
    select s.player_id, count(*) filter (where s.is_correct)::int as correct,
      count(*) filter (where not s.is_correct)::int as wrong
    from public.submissions s where new.game_mode = 'classic' and s.room_id = new.id
    group by s.player_id
  ), totals as (
    select rp.player_id, coalesce(nullif(rp.correct_count, 0), a.correct, 0) as correct,
      coalesce(nullif(rp.wrong_count, 0), a.wrong, 0) as wrong,
      case when new.game_mode = 'gold_quest' then rp.gold else rp.score end as score
    from public.room_players rp left join attempts a on a.player_id = rp.player_id
    where rp.room_id = new.id and rp.kicked_at is null
  ), ranked as (
    select *, rank() over (order by score desc, correct desc, player_id asc) as place
    from totals
  ), settled as (
    update public.room_players rp set final_rank = t.place,
      correct_count = t.correct, wrong_count = t.wrong,
      xp_awarded = case when p.role = 'student' and p.approval_status = 'approved'
                            and u.is_anonymous is not true
        then 50 + t.correct * 15 + case t.place
          when 1 then 100 when 2 then 70 when 3 then 40 when 4 then 20 when 5 then 20 else 0 end
      end
    from ranked t join public.profiles p on p.id = t.player_id join auth.users u on u.id = p.id
    where rp.room_id = new.id and rp.player_id = t.player_id
      and rp.xp_awarded is null and rp.final_rank is null
    returning rp.player_id, rp.xp_awarded, rp.correct_count, rp.wrong_count
  )
  update public.profiles p set total_xp = p.total_xp + s.xp_awarded,
    games_played = p.games_played + 1, total_correct = p.total_correct + s.correct_count,
    total_answered = p.total_answered + s.correct_count + s.wrong_count
  from settled s where p.id = s.player_id and s.xp_awarded is not null;
  return new;
end;
$$;

create trigger award_xp_on_room_finish after update of status on public.game_rooms
for each row when (new.status = 'finished' and old.status <> 'finished')
execute function quiz_private.award_xp_on_room_finish();

create function quiz_private.explorer_student()
returns public.profiles language plpgsql stable security invoker set search_path = ''
as $$
declare
  me public.profiles;
begin
  select p.* into me from public.profiles p join auth.users u on u.id = p.id
    where p.id = auth.uid() and p.role = 'student' and u.is_anonymous is not true;
  if not found then raise exception 'student_required'; end if;
  if me.must_change_password then raise exception 'password_change_required'; end if;
  if me.approval_status <> 'approved' then raise exception 'student_not_approved'; end if;
  return me;
end;
$$;

create function public.update_my_avatar(p_avatar_id text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  me public.profiles;
begin
  perform r.id from public.game_rooms r join public.room_players rp on rp.room_id = r.id
    where rp.player_id = auth.uid() and rp.kicked_at is null and r.status <> 'finished'
    order by r.id for share of r;
  perform 1 from public.profiles where id = auth.uid() for no key update;
  me := quiz_private.explorer_student();
  if p_avatar_id is null or p_avatar_id not in
    ('alchemist','astronaut','robot','slime','cat_scientist','dino_fossil','tesla_mage','cosmic_dragon') then
    raise exception 'invalid_avatar';
  end if;
  if (p_avatar_id = 'tesla_mage' and me.total_xp < 600) or
     (p_avatar_id = 'cosmic_dragon' and me.total_xp < 2400) then
    raise exception 'avatar_locked';
  end if;
  update public.profiles set avatar_id = p_avatar_id where id = me.id;
  update public.room_players rp set avatar_id = p_avatar_id
    from public.game_rooms r where r.id = rp.room_id and r.status <> 'finished'
      and rp.player_id = me.id and rp.kicked_at is null;
end;
$$;

create function public.get_my_explorer_profile()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  me public.profiles := quiz_private.explorer_student();
  history jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'room_id', h.room_id, 'quiz_title', h.quiz_title, 'game_mode', h.game_mode,
    'finished_at', h.finished_at, 'joined_at', h.joined_at, 'score', h.score,
    'final_rank', h.final_rank, 'total_players', (select count(*) from public.room_players m
      where m.room_id = h.room_id and m.kicked_at is null),
    'correct_count', h.correct_count, 'wrong_count', h.wrong_count, 'xp_awarded', h.xp_awarded
  ) order by coalesce(h.finished_at, h.joined_at) desc, h.room_id), '[]'::jsonb)
  into history from (
    select rp.room_id, qs.title as quiz_title, r.game_mode, coalesce(r.finished_at,r.ends_at) as finished_at,
      rp.joined_at, case when r.game_mode = 'gold_quest' then rp.gold else rp.score end as score,
      rp.final_rank, rp.correct_count, rp.wrong_count, rp.xp_awarded
    from public.room_players rp join public.game_rooms r on r.id = rp.room_id
      join public.quiz_sets qs on qs.id = r.quiz_set_id
    where rp.player_id = me.id and r.status = 'finished' and rp.kicked_at is null
    order by coalesce(r.finished_at,r.ends_at,rp.joined_at) desc, rp.room_id limit 15
  ) h;
  return jsonb_build_object('student_code', me.student_code, 'display_name', me.display_name,
    'class_name', me.class_name, 'avatar_id', me.avatar_id, 'total_xp', me.total_xp,
    'games_played', me.games_played, 'total_correct', me.total_correct,
    'total_answered', me.total_answered, 'recent_history', history);
end;
$$;

-- Retain the existing role checks, scoring, answer redaction and report fields.
-- A student's personal result, the report/CSV and the podium share the XP order.
create or replace function public.get_player_summary(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  result jsonb;
  place int;
begin
  perform quiz_private.require_classic(p_room_id);
  if not quiz_private.is_player(p_room_id) then raise exception 'not_a_player'; end if;
  result := quiz_private.get_player_summary(p_room_id);
  if result->>'status' = 'finished' then
    select final_rank into place from public.room_players where room_id = p_room_id and player_id = auth.uid();
    if place is not null then result := jsonb_set(result, '{rank}', to_jsonb(place)); end if;
  end if;
  return result;
end;
$$;

alter function public.get_room_report(uuid) rename to report_before_explorer;
alter function public.report_before_explorer(uuid) set schema quiz_private;
create function public.get_room_report(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  report jsonb := quiz_private.report_before_explorer(p_room_id);
  players jsonb;
begin
  select coalesce(jsonb_agg(item || jsonb_build_object('avatar_id',rp.avatar_id)
    order by rp.final_rank, pos), '[]'::jsonb) into players
  from jsonb_array_elements(report->'players') with ordinality as items(item,pos)
  join public.room_players rp on rp.room_id = p_room_id and rp.player_id = (item->>'player_id')::uuid;
  return jsonb_set(report, '{players}', players);
end;
$$;

revoke all on function quiz_private.snapshot_avatar(), quiz_private.record_finish_time(),
  quiz_private.award_xp_on_room_finish(), quiz_private.explorer_student(),
  quiz_private.report_before_explorer(uuid), public.get_room_report(uuid),
  public.update_my_avatar(text), public.get_my_explorer_profile() from public, anon, authenticated;
grant execute on function public.update_my_avatar(text), public.get_my_explorer_profile(),
  public.get_room_report(uuid) to authenticated;

commit;

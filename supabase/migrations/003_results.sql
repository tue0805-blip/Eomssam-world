begin;

-- The teacher can read their own questions. Never send an answer key to a
-- student, even after reveal. Feedback below uses only their graded submission.
drop function public.get_revealed_answer(uuid);

-- advance_room_state clears question_started_at on reveal. Keep its original
-- database timestamp, including for questions nobody answered.
create table quiz_private.room_rounds (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  started_at timestamptz,
  primary key (room_id, question_id)
);
alter table quiz_private.room_rounds enable row level security;
revoke all on quiz_private.room_rounds from public, anon, authenticated;

create function quiz_private.record_round()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  insert into quiz_private.room_rounds (room_id, question_id, started_at)
  select new.id, q.id, new.question_started_at
  from public.questions q
  where q.quiz_set_id = new.quiz_set_id and q.position = new.current_question_index
  on conflict (room_id, question_id) do update set started_at = excluded.started_at;
  return new;
end;
$$;
revoke all on function quiz_private.record_round() from public, anon, authenticated;

create trigger record_round
after insert or update of status, current_question_index, question_started_at on public.game_rooms
for each row when (new.status = 'playing') execute function quiz_private.record_round();

-- Recover earlier rounds where possible. Only a still-active question has a
-- known start. A legacy finish at index zero without answers is indistinguishable
-- from a cancelled lobby, so count zero rounds for those rooms.
insert into quiz_private.room_rounds (room_id, question_id, started_at)
select r.id, q.id, case when q.position = r.current_question_index then r.question_started_at end
from public.game_rooms r
join public.questions q on q.quiz_set_id = r.quiz_set_id and q.position <= r.current_question_index
where r.status in ('playing', 'revealed') or (
  r.status = 'finished' and (r.current_question_index > 0 or r.submitted_count > 0)
);

-- A single snapshot covers reconnects, missed questions and players below the
-- top five. While playing, the caller can only learn whether they submitted.
create function public.get_player_summary(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_result jsonb;
begin
  with roster as (
    select player_id, nickname, score, streak, count(*) over () as player_count,
      row_number() over (order by score desc, joined_at, player_id) as place
    from public.room_players
    where room_id = p_room_id and kicked_at is null
  )
  select jsonb_build_object(
    'status', r.status,
    'current_question_index', r.current_question_index,
    'nickname', me.nickname,
    'player_count', me.player_count,
    'question_count', history.played,
    'submitted', s.id is not null,
    'score', case when r.status <> 'playing' then me.score end,
    'streak', case when r.status <> 'playing' then
      case when s.is_correct then me.streak else 0 end end,
    'rank', case when r.status in ('revealed', 'finished') then me.place end,
    'correct_count', case when r.status <> 'playing' then history.correct end,
    'marks', case when r.status in ('revealed', 'finished') then history.marks end,
    'prompt', case when r.status = 'revealed' then q.prompt end,
    'selected_text', case when r.status = 'revealed' then q.options[s.selected_index + 1] end,
    'is_correct', case when r.status = 'revealed' then s.is_correct end,
    'points', case when r.status = 'revealed' then s.points end
  ) into v_result
  from public.game_rooms r
  join roster me on me.player_id = v_user
  join public.profiles p on p.id = me.player_id and p.role = 'student'
  left join public.questions q on q.quiz_set_id = r.quiz_set_id and q.position = r.current_question_index
  left join public.submissions s on s.room_id = r.id and s.question_id = q.id and s.player_id = me.player_id
  cross join lateral (
    -- Keep a null in the sequence for each unanswered question.
    select count(*) as played, count(*) filter (where a.is_correct) as correct,
      coalesce(jsonb_agg(a.is_correct order by question.position), '[]'::jsonb) as marks
    from quiz_private.room_rounds rr
    join public.questions question on question.id = rr.question_id
    left join public.submissions a on a.room_id = rr.room_id and a.question_id = rr.question_id
      and a.player_id = v_user
    where rr.room_id = r.id
  ) history
  where r.id = p_room_id;
  if not found then
    raise exception 'not_a_player';
  end if;
  return v_result;
end;
$$;

create function public.get_room_report(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_status text;
  v_pin text;
  v_title text;
  v_result jsonb;
begin
  select r.status, r.pin, qs.title into v_status, v_pin, v_title
  from public.game_rooms r
  join public.quiz_sets qs on qs.id = r.quiz_set_id
  where r.id = p_room_id and r.host_id = auth.uid() and quiz_private.is_teacher();
  if not found then
    raise exception 'not_host';
  elsif v_status <> 'finished' then
    raise exception 'room_not_finished';
  end if;

  with players as (
    select player_id, nickname, score, joined_at from public.room_players
    where room_id = p_room_id and kicked_at is null
  ), rounds as (
    select question_id, started_at from quiz_private.room_rounds
    where room_id = p_room_id
  ), answers as (
    select s.player_id, s.question_id, s.is_correct,
      extract(epoch from s.submitted_at - r.started_at) * 1000 as response_ms
    from public.submissions s
    join players p on p.player_id = s.player_id
    join rounds r on r.question_id = s.question_id
    where s.room_id = p_room_id
  ), by_player as (
    -- AVG excludes unanswered questions and legacy submissions with unknown times.
    select p.player_id, p.nickname, p.score, p.joined_at,
      count(*) filter (where a.is_correct) as correct_count,
      count(a.question_id) as answered_count, round(avg(a.response_ms)) as avg_response_ms
    from players p left join answers a on a.player_id = p.player_id
    group by p.player_id, p.nickname, p.score, p.joined_at
  ), by_question as (
    select q.position, q.prompt, count(*) filter (where a.is_correct) as correct_count,
      count(a.player_id) as answered_count
    from rounds r
    join public.questions q on q.id = r.question_id
    left join answers a on a.question_id = r.question_id
    group by q.id
  )
  select jsonb_build_object(
    'room_id', p_room_id, 'pin', v_pin, 'title', v_title,
    'question_count', (select count(*) from rounds),
    'players', coalesce((
      select jsonb_agg(to_jsonb(p) - 'joined_at' order by p.score desc, p.joined_at, p.player_id)
      from by_player p
    ), '[]'::jsonb),
    'questions', coalesce((
      select jsonb_agg(to_jsonb(q) order by q.position) from by_question q
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.get_player_summary(uuid), public.get_room_report(uuid)
  from public, anon, authenticated;
grant execute on function public.get_player_summary(uuid), public.get_room_report(uuid)
  to authenticated;

commit;

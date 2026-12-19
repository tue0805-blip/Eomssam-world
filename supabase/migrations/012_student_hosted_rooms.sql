begin;

create function public.extract_grade_key(p_student_code text, p_class_name text)
returns text language sql immutable set search_path = ''
as $$
  select case when p_student_code ~ '^[0-9]{7}$' then left(p_student_code,3)
    else split_part(coalesce(p_class_name, ''), ' ', 1) end;
$$;

-- A student can host another user's quiz. Keep the teacher ownership check in
-- lock_quiz, and retain cascading FKs to both the quiz and the actual host.
alter table public.game_rooms
  drop constraint game_rooms_quiz_set_id_host_id_fkey,
  add foreign key (quiz_set_id) references public.quiz_sets(id) on delete cascade,
  add foreign key (host_id) references public.profiles(id) on delete cascade,
  add column host_type text not null default 'teacher' check (host_type in ('teacher','student')),
  add column allowed_grade_key text,
  add constraint room_grade check (case when host_type='student'
    then nullif(btrim(allowed_grade_key),'') is not null else allowed_grade_key is null end),
  add column max_players int not null default 30 check (max_players between 2 and 60),
  add column if not exists battle_auto_advance boolean not null default true,
  -- Also support installations without the optional classic controls.
  add column if not exists classic_auto_advance boolean not null default false,
  add column if not exists classic_leaderboard_sec int not null default 5,
  add column if not exists auto_close_on_all_submitted boolean not null default true,
  add column student_phase_started_at timestamptz,
  add column student_cancelled boolean not null default false;

-- "revealed" is an active classic round too.
create unique index one_student_room_per_host on public.game_rooms(host_id)
  where host_type='student' and status <> 'finished';
create index active_class_rooms on public.game_rooms(allowed_grade_key,created_at desc)
  where host_type='student' and status <> 'finished';

-- Keep only the keys required to block a kicked user's PIN re-entry. The
-- lobby, game and XP code should no longer see a participant in this seat.
create table quiz_private.student_room_kicks (
  room_id uuid references public.game_rooms(id) on delete cascade,
  player_id uuid references public.profiles(id) on delete cascade,
  primary key (room_id,player_id)
);
revoke all on quiz_private.student_room_kicks from public,anon,authenticated;

alter table public.quiz_sets add column is_student_playable boolean not null default true;
alter table public.platform_settings
  add column student_room_creation_enabled boolean not null default true,
  add column student_room_awards_xp boolean not null default false;

-- Preserve visibility when save_quiz archives a played set and makes a new ID.
alter function public.save_quiz(uuid,text,jsonb) set schema quiz_private;
create function public.save_quiz(p_quiz_set_id uuid, p_title text, p_questions jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  saved_id uuid := quiz_private.save_quiz(p_quiz_set_id, p_title, p_questions);
begin
  if p_quiz_set_id is not null and saved_id <> p_quiz_set_id then
    update public.quiz_sets set is_student_playable =
      (select is_student_playable from public.quiz_sets where id=p_quiz_set_id)
      where id=saved_id;
  end if;
  return saved_id;
end;
$$;

create function public.toggle_quiz_student_playable(p_quiz_set_id uuid,p_playable boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform quiz_private.lock_quiz(p_quiz_set_id, false);
  update public.quiz_sets set is_student_playable=p_playable where id=p_quiz_set_id;
end;
$$;

create function public.update_student_room_settings(p_enabled boolean,p_awards_xp boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not quiz_private.is_teacher() then raise exception 'teacher_required'; end if;
  update public.platform_settings set student_room_creation_enabled=p_enabled,
    student_room_awards_xp=p_awards_xp, updated_at=now(), updated_by=auth.uid() where id=1;
end;
$$;

create function public.get_student_playable_quizzes()
returns table(id uuid, title text, description text, question_count int)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not quiz_private.is_teacher() then perform quiz_private.explorer_student(); end if;
  return query select s.id, s.title, to_jsonb(s)->>'description', count(*)::int
    from public.quiz_sets s join public.questions q on q.quiz_set_id=s.id
    where s.is_student_playable and not s.archived
    group by s.id order by s.created_at desc, s.id;
end;
$$;

-- Membership is checked again on every read, including after a grade change,
-- approval reversal, or password reset. Anonymous teacher-room play is unchanged.
create or replace function quiz_private.is_player(p_room_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.room_players rp join public.profiles p on p.id=rp.player_id
    join public.game_rooms r on r.id=rp.room_id
    where rp.room_id=p_room_id and rp.player_id=auth.uid() and rp.kicked_at is null
      and p.role='student' and p.approval_status='approved' and not p.must_change_password
      and (r.host_type='teacher' or (
        public.extract_grade_key(p.student_code,p.class_name)=r.allowed_grade_key
        and exists (select from auth.users u where u.id=p.id and u.is_anonymous is not true)))
  );
$$;

-- Never stream raw opponents' nicknames, even to the student who hosts.
create policy student_room_privacy on public.room_players as restrictive for select to authenticated
  using (player_id=auth.uid() or exists (
    select from public.game_rooms r where r.id=room_players.room_id and r.host_type='teacher'
  ));

create function quiz_private.mask_student_room_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select from public.game_rooms where id=new.room_id and host_type='student') then
    new.actor_nickname := public.mask_name_with_o(new.actor_nickname);
    if new.target_nickname is not null then
      new.target_nickname := public.mask_name_with_o(new.target_nickname);
    end if;
  end if;
  return new;
end;
$$;
create trigger mask_student_room_event before insert on public.room_events
  for each row when (new.actor_player_id is not null)
  execute function quiz_private.mask_student_room_event();

-- Student lobbies and the two legacy leaderboards use this allowlist. Battle
-- matches and the in-question classic UI keep their original private snapshots.
create function public.get_student_room_roster(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  r public.game_rooms;
begin
  select * into r from public.game_rooms where id=p_room_id and host_type='student';
  if not found or not quiz_private.is_player(p_room_id) then raise exception 'not_a_player'; end if;
  return jsonb_build_object(
    'quiz_title', (select title from public.quiz_sets where id=r.quiz_set_id),
    'players', coalesce((select jsonb_agg(jsonb_build_object(
      'player_id',p.player_id, 'nickname',public.mask_name_with_o(p.nickname),
      'avatar_id',p.avatar_id, 'joined_at',p.joined_at, 'score',p.score, 'gold',p.gold,
      'streak',p.streak, 'correct_count',p.correct_count, 'wrong_count',p.wrong_count,
      'final_rank',p.final_rank, 'xp_awarded',p.xp_awarded
    ) order by p.score desc,p.joined_at,p.player_id)
    from public.room_players p where p.room_id=r.id and p.kicked_at is null
      and (r.status<>'playing' or r.game_mode='gold_quest')), '[]'::jsonb));
end;
$$;
-- Realtime cannot deliver a new room to non-members through game_rooms RLS.
-- Relay only an invalidation per grade. No room IDs, PINs or student data.
create table public.student_room_updates (
  grade_key text primary key,
  changed_at timestamptz not null default clock_timestamp()
);
alter table public.student_room_updates enable row level security;
revoke all on public.student_room_updates from public, anon, authenticated;
grant select on public.student_room_updates to authenticated;

create function quiz_private.my_room_grade()
returns text language sql stable security definer set search_path = ''
as $$
  select public.extract_grade_key(p.student_code,p.class_name)
  from public.profiles p join auth.users u on p.id=u.id where p.id=auth.uid()
    and p.role='student' and p.approval_status='approved' and not p.must_change_password
    and u.is_anonymous is not true;
$$;
create policy read_room_updates on public.student_room_updates for select to authenticated
  using ((select quiz_private.is_teacher()) or grade_key=(select quiz_private.my_room_grade()));
alter publication supabase_realtime add table public.student_room_updates;

create function quiz_private.notify_student_lounge()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  grade text;
begin
  if tg_table_name='game_rooms' then
    grade := new.allowed_grade_key;
  else
    select allowed_grade_key into grade from public.game_rooms
      where id=coalesce(new.room_id,old.room_id) and host_type='student' and status<>'finished';
  end if;
  if grade is not null then
    insert into public.student_room_updates(grade_key) values(grade)
    on conflict(grade_key) do update set changed_at=excluded.changed_at;
  end if;
  return null;
end;
$$;
create trigger student_room_refresh after update of status on public.game_rooms
  for each row when (new.host_type='student' and old.status is distinct from new.status)
  execute function quiz_private.notify_student_lounge();
create trigger student_roster_refresh after insert or delete or update of kicked_at,nickname,avatar_id
  on public.room_players for each row execute function quiz_private.notify_student_lounge();

create function public.get_grade_student_rooms()
returns setof jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  teacher boolean := quiz_private.is_teacher();
  me public.profiles;
  grade text;
begin
  if not teacher then
    me := quiz_private.explorer_student();
    grade := public.extract_grade_key(me.student_code,me.class_name);
  end if;
  return query
    select jsonb_build_object(
      'room_id',r.id,'pin_code',r.pin,'game_mode',r.game_mode,'quiz_title',s.title,
      'question_count',(select count(*) from public.questions q where q.quiz_set_id=s.id),
      'status',case when r.status='revealed' then 'playing' else r.status end,
      'max_players',r.max_players,'allowed_grade_key',r.allowed_grade_key,
      'duration_sec',r.duration_sec,'starting_energy',r.starting_energy,'shuffle_choices',r.shuffle_choices,
      'is_host',r.host_id=auth.uid(),'is_joined',coalesce(m.joined,false),
      'created_at',r.created_at,'participants',coalesce(m.members,'[]'::jsonb)
    )
    from public.game_rooms r join public.quiz_sets s on s.id=r.quiz_set_id
    cross join lateral (
      select bool_or(rp.player_id=auth.uid()) as joined,
        jsonb_agg(jsonb_build_object('player_id',rp.player_id,'avatar_id',rp.avatar_id,
          'is_host',rp.player_id=r.host_id,'is_me',rp.player_id=auth.uid()) ||
          case when teacher then jsonb_build_object('display_name',coalesce(p.display_name,rp.nickname),'class_name',p.class_name)
            else jsonb_build_object('display_name',public.mask_name_with_o(rp.nickname)) end
          order by (rp.player_id=r.host_id) desc,rp.joined_at,rp.id) as members
      from public.room_players rp join public.profiles p on p.id=rp.player_id
      where rp.room_id=r.id and rp.kicked_at is null
    ) m
    where r.host_type='student' and r.status<>'finished'
      and (teacher or (r.allowed_grade_key=grade
        and (r.status<>'waiting' or coalesce(r.roster_changed_at,r.created_at)>now()-interval '30 minutes')
        and not exists (select from quiz_private.student_room_kicks k
          where k.room_id=r.id and k.player_id=auth.uid())))
    order by r.created_at desc;
end;
$$;

create function public.create_student_room(
  p_quiz_set_id uuid, p_game_mode text, p_max_players int default 20,
  p_duration_sec int default 300, p_allow_steal_swap boolean default true,
  p_steal_swap_timeout_sec int default 15, p_starting_energy int default 5,
  p_shuffle_choices boolean default true
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  me public.profiles;
  grade text;
  room_pin text;
  new_id uuid;
begin
  perform from public.profiles where id=auth.uid() for share;
  me := quiz_private.explorer_student();
  grade := public.extract_grade_key(me.student_code,me.class_name);
  if nullif(btrim(grade),'') is null then raise exception '학년 정보를 확인해 주세요.'; end if;
  if not exists (select from public.platform_settings where id=1 and student_room_creation_enabled for share)
    then raise exception '현재 선생님이 자유 방 개설을 잠시 닫아 두었습니다.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('student-room:' || me.id,0));
  update public.game_rooms r set status='finished', student_cancelled=true,
    battle_phase=case when game_mode='battle_royale' then 'finished' else battle_phase end
    where r.host_id=me.id and r.host_type='student' and r.status='waiting'
      and coalesce(r.roster_changed_at,r.created_at)<=now()-interval '30 minutes'
      and not exists (select from public.room_players p where p.room_id=r.id
        and p.player_id<>me.id and p.kicked_at is null);
  if exists (select from public.game_rooms where host_id=me.id and host_type='student' and status<>'finished')
    then raise exception '이미 진행 중인 방이 있습니다. 기존 방을 닫은 뒤 새로 만들어 주세요.'; end if;
  perform from public.quiz_sets where id=p_quiz_set_id and not archived and is_student_playable for share;
  if not found or not exists (select from public.questions where quiz_set_id=p_quiz_set_id) then
    raise exception '학생이 사용할 수 있는 퀴즈가 아닙니다.';
  end if;
  if p_game_mode not in ('classic','gold_quest','battle_royale')
    or p_starting_energy not in (3,5,7) or p_duration_sec not in (180,300,420)
    or p_steal_swap_timeout_sec not in (10,15,20) or p_max_players not between 2 and 60
    then raise exception '방 옵션을 확인해 주세요.'; end if;
  for attempt in 1..32 loop
    room_pin := lpad((('x'||left(gen_random_uuid()::text,8))::bit(32)::bigint % 1000000)::text,6,'0');
    insert into public.game_rooms(quiz_set_id,host_id,host_type,allowed_grade_key,pin,game_mode,
      max_players,duration_sec,allow_steal_swap,steal_swap_timeout_sec,starting_energy,shuffle_choices,
      classic_auto_advance,classic_leaderboard_sec,auto_close_on_all_submitted,battle_auto_advance)
    values(p_quiz_set_id,me.id,'student',grade,room_pin,p_game_mode,p_max_players,p_duration_sec,
      p_allow_steal_swap,p_steal_swap_timeout_sec,p_starting_energy,p_shuffle_choices,true,5,true,true)
    on conflict(pin) do nothing returning id into new_id;
    exit when found;
  end loop;
  if new_id is null then raise exception 'pin_unavailable'; end if;
  insert into public.room_players(room_id,player_id,nickname,avatar_id)
    values(new_id,me.id,coalesce(me.display_name,'탐험가'),me.avatar_id);
  return jsonb_build_object('room_id',new_id,'pin_code',room_pin,'allowed_grade_key',grade);
end;
$$;

-- Both PIN entry points use the same decision. Keep the previous teacher
-- entry implementation, including its anonymous nickname validation.
alter function public.join_room(text,text) rename to join_teacher_room;
alter function public.join_teacher_room(text,text) set schema quiz_private;
create function public.join_game_room(p_pin_code text, p_nickname text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms;
  me public.profiles;
begin
  select * into r from public.game_rooms where pin=p_pin_code and host_type='student' for update;
  if not found then
    perform from public.game_rooms where pin=p_pin_code and host_type='teacher' for share;
    if not found then raise exception 'invalid_pin'; end if;
    return quiz_private.join_teacher_room(p_pin_code,p_nickname);
  end if;
  select p.* into me from public.profiles p join auth.users u on u.id=p.id
    where p.id=auth.uid() and p.role='student' and p.approval_status='approved'
      and not p.must_change_password and u.is_anonymous is not true for share of p;
  if not found then
    raise exception '학생 개설 방은 승인된 학생 계정으로 로그인 후 입장할 수 있습니다.';
  end if;
  if public.extract_grade_key(me.student_code,me.class_name) is distinct from r.allowed_grade_key
    then raise exception '같은 학년 학생만 입장할 수 있는 방입니다.'; end if;
  if exists (select from quiz_private.student_room_kicks where room_id=r.id and player_id=me.id)
    then raise exception 'player_kicked'; end if;
  if exists (select from public.room_players where room_id=r.id and player_id=me.id and kicked_at is null)
    then return r.id; end if;
  if r.status<>'waiting' or coalesce(r.roster_changed_at,r.created_at)<=now()-interval '30 minutes'
    then raise exception 'room_closed'; end if;
  if (select count(*) from public.room_players where room_id=r.id and kicked_at is null)>=r.max_players
    then raise exception '정원이 가득 찼습니다.'; end if;
  insert into public.room_players(room_id,player_id,nickname,avatar_id)
    values(r.id,me.id,coalesce(me.display_name,'탐험가'),me.avatar_id);
  update public.game_rooms set roster_changed_at=clock_timestamp() where id=r.id;
  return r.id;
end;
$$;

create function public.join_room(p_pin text,p_nickname text)
returns uuid language sql security definer set search_path = ''
as $$ select public.join_game_room(p_pin,p_nickname); $$;
-- Lock the room, then authorize the action. Never grant student hosts access
-- to lock_host_room (teacher controls, reports and any optional pause RPC).
create function quiz_private.lock_student_host(p_room_id uuid, allow_teacher boolean default false)
returns public.game_rooms language plpgsql set search_path = ''
as $$
declare
  r public.game_rooms;
begin
  select * into r from public.game_rooms where id=p_room_id and host_type='student' for update;
  if not found or not ((r.host_id=auth.uid() and quiz_private.is_player(r.id))
    or (allow_teacher and quiz_private.is_teacher())) then raise exception 'not_host'; end if;
  return r;
end;
$$;

create function public.close_student_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_student_host(p_room_id,true);
begin
  update public.game_rooms set status='finished',question_started_at=null,student_cancelled=true,
    ends_at=case when ends_at is not null then least(clock_timestamp(),ends_at) end,
    battle_phase=case when game_mode='battle_royale' then 'finished' else battle_phase end
    where id=r.id and status<>'finished';
end;
$$;

create function public.kick_student_room_player(p_room_id uuid,p_player_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_student_host(p_room_id,true);
begin
  if r.status<>'waiting' or p_player_id=r.host_id then raise exception 'invalid_transition'; end if;
  delete from public.room_players where room_id=r.id and player_id=p_player_id;
  if not found then raise exception 'not_a_player'; end if;
  insert into quiz_private.student_room_kicks(room_id,player_id) values(r.id,p_player_id);
  update public.game_rooms set roster_changed_at=clock_timestamp() where id=r.id;
end;
$$;

-- A role/grade change after entry must also invalidate writes made with a
-- previously loaded question or match. Keep the existing teacher-room paths.
alter function public.submit_answer(uuid,uuid,int) rename to submit_classic_answer;
alter function public.submit_classic_answer(uuid,uuid,int) set schema quiz_private;
create function public.submit_answer(p_room_id uuid,p_question_id uuid,p_selected_index int)
returns table(is_correct boolean,points int,score int,streak int)
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select from public.game_rooms where id=p_room_id and host_type='student')
    and not quiz_private.is_player(p_room_id) then raise exception 'not_a_player'; end if;
  return query select * from quiz_private.submit_classic_answer(p_room_id,p_question_id,p_selected_index);
end;
$$;

alter function public.submit_battle_answer(uuid,uuid,int) set schema quiz_private;
create function public.submit_battle_answer(p_room_id uuid,p_match_id uuid,p_selected_index int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select from public.game_rooms where id=p_room_id and host_type='student')
    and not quiz_private.is_player(p_room_id) then raise exception 'not_a_player'; end if;
  return quiz_private.submit_battle_answer(p_room_id,p_match_id,p_selected_index);
end;
$$;

create function quiz_private.student_phase_clock()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.student_phase_started_at := clock_timestamp();
  return new;
end;
$$;
create trigger student_phase_clock before update of status,battle_phase on public.game_rooms
  for each row when (new.host_type='student' and (old.status is distinct from new.status
    or old.battle_phase is distinct from new.battle_phase))
  execute function quiz_private.student_phase_clock();

-- Single server-side decision used by both explicit classic actions and the
-- host heartbeat. No client timestamp, answer key or teacher board is needed.
create function quiz_private.student_action(r public.game_rooms)
returns text language plpgsql stable set search_path = ''
as $$
begin
  if r.status='waiting' then return 'start'; end if;
  if r.status='finished' then return null; end if;
  if r.game_mode='classic' then
    if r.status='playing' and (
      r.submitted_count >= (select count(*) from public.room_players where room_id=r.id and kicked_at is null)
      or now() >= r.question_started_at + (select make_interval(secs=>time_limit_seconds)
        from public.questions where quiz_set_id=r.quiz_set_id and position=r.current_question_index)
    ) then return 'reveal'; end if;
    if r.status='revealed' and now() >= r.student_phase_started_at + interval '5 seconds' then
      if exists (select from public.questions where quiz_set_id=r.quiz_set_id
        and position=r.current_question_index+1) then return 'next'; end if;
      return 'finish';
    end if;
  elsif r.game_mode='gold_quest' then
    if now()>=r.ends_at then return 'finish'; end if;
  elsif r.game_mode='battle_royale' then
    if r.battle_phase='matchup' and now()>=r.student_phase_started_at + interval '3 seconds'
      then return 'begin'; end if;
    if r.battle_phase='question' and (now()>r.round_ends_at + interval '1 second' or not exists (
      select from public.battle_matches where room_id=r.id and round_number=r.battle_round
        and (p1_submitted_at is null or (not is_bye and p2_submitted_at is null))
    )) then return 'resolve'; end if;
    if r.battle_phase='round_result' and now()>=r.student_phase_started_at + interval '4 seconds'
      then return 'prepare'; end if;
  end if;
  return null;
end;
$$;

alter function public.advance_room_state(uuid,text,int) rename to teacher_advance;
alter function public.teacher_advance(uuid,text,int) set schema quiz_private;
create function public.advance_room_state(p_room_id uuid,p_action text,p_expected_index int)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms;
begin
  if not exists (select from public.game_rooms where id=p_room_id and host_type='student') then
    perform quiz_private.teacher_advance(p_room_id,p_action,p_expected_index);
    return;
  end if;
  r := quiz_private.lock_student_host(p_room_id);
  if p_expected_index is distinct from r.current_question_index then raise exception 'stale_room'; end if;
  if r.game_mode<>'classic' or p_action is null or p_action is distinct from quiz_private.student_action(r)
    then raise exception 'invalid_transition'; end if;
  if p_action in ('start','next') then
    update public.game_rooms set status='playing',submitted_count=0,question_started_at=now(),
      current_question_index=r.current_question_index + (p_action='next')::int where id=r.id;
  else
    update public.game_rooms set status=case when p_action='reveal' then 'revealed' else 'finished' end,
      question_started_at=null where id=r.id;
  end if;
end;
$$;

-- finish_gold_quest(false) already permits members only after ends_at.
alter function public.start_gold_quest(uuid) set schema quiz_private;
create function public.start_gold_quest(p_room_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms;
  start_time timestamptz;
begin
  if not exists (select from public.game_rooms where id=p_room_id and host_type='student') then
    perform quiz_private.start_gold_quest(p_room_id);
    return;
  end if;
  r := quiz_private.lock_student_host(p_room_id);
  if r.game_mode<>'gold_quest' or r.status<>'waiting' then raise exception 'invalid_transition'; end if;
  start_time := clock_timestamp();
  update public.game_rooms set status='playing',question_started_at=start_time,
    ends_at=start_time + make_interval(secs=>r.duration_sec) where id=r.id;
end;
$$;

-- Battle start/prepare/begin/resolve/finish all use this lock. Existing
-- resolve_battle_round enforces submissions and its one-second grace period.
create or replace function quiz_private.lock_battle_room(p_room_id uuid)
returns public.game_rooms language plpgsql set search_path = ''
as $$
declare
  r public.game_rooms;
begin
  if exists (select from public.game_rooms where id=p_room_id and host_type='student') then
    r := quiz_private.lock_student_host(p_room_id);
    if r.battle_phase in ('matchup','round_result') and quiz_private.student_action(r) is null
      and (r.battle_phase='matchup' or (select count(*) from public.room_players where room_id=r.id
        and kicked_at is null and not is_eliminated and energy>0)>1)
      then raise exception 'invalid_transition'; end if;
  else
    r := quiz_private.lock_host_room(p_room_id);
  end if;
  if r.game_mode<>'battle_royale' then raise exception 'invalid_mode'; end if;
  return r;
end;
$$;

alter function public.finish_battle_royale_room(uuid) set schema quiz_private;
create function public.finish_battle_royale_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_battle_room(p_room_id);
begin
  if r.host_type='student' and r.status<>'finished' and
    (r.battle_phase<>'round_result' or (select count(*) from public.room_players where room_id=r.id
      and kicked_at is null and not is_eliminated and energy>0)>1)
    then raise exception 'invalid_transition'; end if;
  perform quiz_private.finish_battle_royale_room(p_room_id);
end;
$$;

create function public.tick_student_room(p_room_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_student_host(p_room_id);
  action text := quiz_private.student_action(r);
begin
  if action is null or action='start' then return false; end if;
  if r.game_mode='classic' then perform public.advance_room_state(r.id,action,r.current_question_index);
  elsif r.game_mode='gold_quest' then perform public.finish_gold_quest(r.id,false);
  elsif action='begin' then perform public.begin_battle_question(r.id);
  elsif action='resolve' then perform public.resolve_battle_round(r.id);
  elsif action='prepare' then perform public.prepare_next_battle_round(r.id);
  end if;
  return true;
end;
$$;

create or replace function quiz_private.award_xp_on_room_finish()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  pay_xp boolean := true;
begin
  if new.host_type='student' and new.student_cancelled then
    update public.room_players set xp_awarded=0 where room_id=new.id and kicked_at is null and xp_awarded is null;
    return new;
  end if;
  if new.game_mode = 'battle_royale' and new.battle_round = 0 then
    return new; -- Cancelling before the first question earns no XP.
  end if;

  -- Always lock overlapping class rosters in the same order.
  perform p.id from public.profiles p
    join public.room_players rp on rp.player_id = p.id
    where rp.room_id = new.id and rp.kicked_at is null
    order by p.id for no key update of p;

  if new.host_type='student' then
    pay_xp := old.status <> 'waiting'
      and exists (select from public.platform_settings where id=1 and student_room_awards_xp)
      and (select count(*) from public.room_players rp join public.profiles p on p.id=rp.player_id
        where rp.room_id=new.id and rp.kicked_at is null and p.role='student'
          and p.approval_status='approved' and not p.must_change_password
          and public.extract_grade_key(p.student_code,p.class_name)=new.allowed_grade_key)>=2;
  end if;

  -- Classic games store answers individually. Gold uses its own live counters
  -- and balance. The unique player_id is the player key within this room.
  with attempts as (
    select s.player_id, count(*) filter (where s.is_correct)::int as correct,
      count(*) filter (where not s.is_correct)::int as wrong
    from public.submissions s where new.game_mode = 'classic' and s.room_id = new.id
    group by s.player_id
  ), totals as (
    select rp.player_id, rp.eliminated_round, rp.energy,
      coalesce(nullif(rp.correct_count, 0), a.correct, 0) as correct,
      coalesce(nullif(rp.wrong_count, 0), a.wrong, 0) as wrong,
      case when new.game_mode = 'gold_quest' then rp.gold else rp.score end as score
    from public.room_players rp left join attempts a on a.player_id = rp.player_id
    where rp.room_id = new.id and rp.kicked_at is null
  ), ranked as (
    -- Live contenders first, then the last eliminated. Preserve the original
    -- score / gold ordering for the other modes, and the 005 XP formula.
    select *, rank() over (order by
      case when new.game_mode = 'battle_royale' then eliminated_round end desc nulls first,
      case when new.game_mode = 'battle_royale' then energy else score end desc,
      correct desc, player_id asc) as place
    from totals
  ), settled as (
    update public.room_players rp set final_rank = t.place,
      correct_count = t.correct, wrong_count = t.wrong,
      xp_awarded = case when not pay_xp or (new.host_type='student' and (p.must_change_password
        or public.extract_grade_key(p.student_code,p.class_name)<>new.allowed_grade_key)) then 0
        when p.role = 'student' and p.approval_status = 'approved'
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
  from settled s where p.id = s.player_id and s.xp_awarded > 0;
  return new;
end;
$$;

-- ALTER FUNCTION ... SET SCHEMA retains its old grants.
revoke all on function quiz_private.save_quiz(uuid,text,jsonb),quiz_private.join_teacher_room(text,text),
  quiz_private.teacher_advance(uuid,text,int),quiz_private.start_gold_quest(uuid),
  quiz_private.submit_classic_answer(uuid,uuid,int),quiz_private.submit_battle_answer(uuid,uuid,int),
  quiz_private.finish_battle_royale_room(uuid),quiz_private.lock_student_host(uuid,boolean),
  quiz_private.mask_student_room_event(),quiz_private.notify_student_lounge(),
  quiz_private.student_phase_clock(),quiz_private.student_action(public.game_rooms),
  public.extract_grade_key(text,text),public.save_quiz(uuid,text,jsonb),
  public.toggle_quiz_student_playable(uuid,boolean),public.update_student_room_settings(boolean,boolean),
  public.get_student_playable_quizzes(),public.get_student_room_roster(uuid),public.get_grade_student_rooms(),
  public.create_student_room(uuid,text,int,int,boolean,int,int,boolean),public.join_game_room(text,text),
  public.join_room(text,text),public.close_student_room(uuid),public.kick_student_room_player(uuid,uuid),
  public.submit_answer(uuid,uuid,int),public.submit_battle_answer(uuid,uuid,int),
  public.advance_room_state(uuid,text,int),public.start_gold_quest(uuid),
  public.finish_battle_royale_room(uuid),public.tick_student_room(uuid),quiz_private.my_room_grade()
  from public,anon,authenticated;
grant execute on function public.extract_grade_key(text,text),public.save_quiz(uuid,text,jsonb),
  public.toggle_quiz_student_playable(uuid,boolean),public.update_student_room_settings(boolean,boolean),
  public.get_student_playable_quizzes(),public.get_student_room_roster(uuid),public.get_grade_student_rooms(),
  public.create_student_room(uuid,text,int,int,boolean,int,int,boolean),public.join_game_room(text,text),
  public.join_room(text,text),public.close_student_room(uuid),public.kick_student_room_player(uuid,uuid),
  public.submit_answer(uuid,uuid,int),public.submit_battle_answer(uuid,uuid,int),
  public.advance_room_state(uuid,text,int),public.start_gold_quest(uuid),
  public.finish_battle_royale_room(uuid),public.tick_student_room(uuid),quiz_private.my_room_grade() to authenticated;

notify pgrst,'reload schema';
commit;

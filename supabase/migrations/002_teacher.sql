begin;

alter table public.quiz_sets add column archived boolean not null default false;
alter table public.questions add column base_points int not null default 1000
  check (base_points between 1 and 10000);
alter table public.room_players add column kicked_at timestamptz;
alter table public.game_rooms
  drop constraint game_rooms_status_check,
  add constraint game_rooms_status_check check (status in ('waiting', 'playing', 'revealed', 'finished')),
  add column submitted_count int not null default 0 check (submitted_count >= 0),
  add column roster_changed_at timestamptz;

-- Existing sessions may already have answers for the current question.
update public.game_rooms r
set submitted_count = (
  select count(*) from public.submissions s
  join public.questions q on q.id = s.question_id
  where s.room_id = r.id and q.position = r.current_question_index
)
where r.status <> 'waiting';

-- Mutations now go through the RPCs only, including the clock and transitions.
drop trigger advance_room on public.game_rooms;
drop function quiz_private.advance_room();
revoke insert, update, delete on public.quiz_sets, public.questions, public.game_rooms
  from public, anon, authenticated;
drop policy create_room on public.game_rooms;
drop policy control_room on public.game_rooms;
drop policy own_quizzes on public.quiz_sets;
drop policy own_questions on public.questions;
create policy own_quizzes on public.quiz_sets for select to authenticated
  using (teacher_id = (select auth.uid()) and (select quiz_private.is_teacher()));
create policy own_questions on public.questions for select to authenticated
  using (exists (select from public.quiz_sets s where s.id = quiz_set_id));

-- Both the room SELECT policy and get_active_question from 001 use this check.
create or replace function quiz_private.is_player(p_room_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.room_players
    where room_id = p_room_id and player_id = auth.uid() and kicked_at is null
  );
$$;

-- Score and streak changes can give away correctness. Hide *all* player rows
-- during play from students, including through Realtime. A removed player
-- still receives their own kick update, and the others refresh via the room.
alter policy read_leaderboard on public.room_players
  using ((player_id = (select auth.uid()) and kicked_at is not null) or exists (
    select from public.game_rooms r where r.id = room_players.room_id
      and ((r.host_id = (select auth.uid()) and (select quiz_private.is_teacher()))
        or (r.status <> 'playing' and room_players.kicked_at is null))
  ));
alter policy read_answers on public.submissions
  using (exists (
    select from public.game_rooms r where r.id = submissions.room_id
      and ((r.host_id = (select auth.uid()) and (select quiz_private.is_teacher()))
        or (r.status <> 'playing' and submissions.player_id = (select auth.uid())))
  ));

-- Room creation and edits lock the same quiz row so a game cannot start on a
-- partially replaced set of questions. All quiz mutation RPCs check ownership.
create function quiz_private.lock_quiz(p_quiz_set_id uuid, p_edit boolean)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if not quiz_private.is_teacher() then
    raise exception 'teacher_required';
  end if;
  perform from public.quiz_sets
    where id = p_quiz_set_id and teacher_id = auth.uid() and not archived for update;
  if not found then
    raise exception 'quiz_not_found';
  end if;
  if p_edit and exists (
    select from public.game_rooms where quiz_set_id = p_quiz_set_id and status <> 'finished'
  ) then
    raise exception 'quiz_in_use';
  end if;
end;
$$;

create function public.save_quiz(p_quiz_set_id uuid, p_title text, p_questions jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := p_quiz_set_id;
  v_question jsonb;
  v_position int := 0;
begin
  if v_id is not null then
    perform quiz_private.lock_quiz(v_id, true);
  elsif not quiz_private.is_teacher() then
    raise exception 'teacher_required';
  end if;
  if p_title is null or p_title !~ '[^[:space:]]' or char_length(btrim(p_title)) > 120
      or jsonb_typeof(p_questions) is distinct from 'array' then
    raise exception 'invalid_quiz';
  end if;
  if jsonb_array_length(p_questions) not between 1 and 200 then
    raise exception 'invalid_quiz';
  end if;

  -- Keep old question IDs and answer keys intact for completed games.
  if v_id is not null and exists (select from public.game_rooms where quiz_set_id = v_id) then
    update public.quiz_sets set archived = true where id = v_id;
    v_id := null;
  end if;
  if v_id is null then
    insert into public.quiz_sets (title) values (btrim(p_title)) returning id into v_id;
  else
    update public.quiz_sets set title = btrim(p_title) where id = v_id;
    delete from public.questions where quiz_set_id = v_id;
  end if;

  for v_question in select value from jsonb_array_elements(p_questions) loop
    if jsonb_typeof(v_question->'prompt') is distinct from 'string'
        or (v_question->>'prompt') !~ '[^[:space:]]'
        or char_length(btrim(v_question->>'prompt')) > 2000
        or jsonb_typeof(v_question->'options') is distinct from 'array'
        or jsonb_typeof(v_question->'correct_index') is distinct from 'number'
        or jsonb_typeof(v_question->'time_limit_seconds') is distinct from 'number'
        or jsonb_typeof(v_question->'base_points') is distinct from 'number' then
      raise exception 'invalid_question';
    end if;
    if jsonb_array_length(v_question->'options') not between 2 and 4 or exists (
      select from jsonb_array_elements(v_question->'options')
      where jsonb_typeof(value) <> 'string' or (value #>> '{}') !~ '[^[:space:]]'
        or char_length(btrim(value #>> '{}')) > 500
    ) then
      raise exception 'invalid_question';
    end if;
    -- Column constraints enforce the answer, duration and point ranges.
    insert into public.questions
      (quiz_set_id, position, prompt, options, correct_index, time_limit_seconds, base_points)
    values (
      v_id, v_position, btrim(v_question->>'prompt'),
      array(select btrim(value) from jsonb_array_elements_text(v_question->'options')),
      (v_question->>'correct_index')::int, (v_question->>'time_limit_seconds')::int,
      (v_question->>'base_points')::int
    );
    v_position := v_position + 1;
  end loop;
  return v_id;
exception when data_exception or check_violation or not_null_violation then
  raise exception 'invalid_question';
end;
$$;

create function public.delete_quiz(p_quiz_set_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform quiz_private.lock_quiz(p_quiz_set_id, true);
  update public.quiz_sets set archived = true where id = p_quiz_set_id;
end;
$$;

create function public.create_game_room(p_quiz_set_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_pin text;
begin
  perform quiz_private.lock_quiz(p_quiz_set_id, false);
  if not exists (
    select from public.questions where quiz_set_id = p_quiz_set_id
    having min(position) = 0 and max(position) = count(*) - 1
  ) then
    raise exception 'missing_question';
  end if;
  for attempt in 1..32 loop
    -- Use the random first 32 bits of a v4 UUID and preserve leading zeroes.
    v_pin := lpad((('x' || left(gen_random_uuid()::text, 8))::bit(32)::bigint % 1000000)::text, 6, '0');
    insert into public.game_rooms (quiz_set_id, pin) values (p_quiz_set_id, v_pin)
      on conflict (pin) do nothing;
    if found then
      return v_pin;
    end if;
  end loop;
  raise exception 'pin_unavailable';
end;
$$;

create function quiz_private.lock_host_room(p_room_id uuid)
returns public.game_rooms language plpgsql security invoker set search_path = ''
as $$
declare
  v_room public.game_rooms;
begin
  select * into v_room from public.game_rooms
    where id = p_room_id and host_id = auth.uid() and quiz_private.is_teacher() for update;
  if not found then
    raise exception 'not_host';
  end if;
  return v_room;
end;
$$;

create function public.advance_room_state(p_room_id uuid, p_action text, p_expected_index int)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_room public.game_rooms := quiz_private.lock_host_room(p_room_id);
  v_index int := v_room.current_question_index;
begin
  if p_expected_index is distinct from v_index then
    raise exception 'stale_room';
  end if;
  if (p_action = 'start' and v_room.status = 'waiting')
      or (p_action = 'next' and v_room.status = 'revealed') then
    if p_action = 'next' then
      v_index := v_index + 1;
    end if;
    if not exists (
      select from public.questions where quiz_set_id = v_room.quiz_set_id and position = v_index
    ) then
      raise exception 'missing_question';
    end if;
    update public.game_rooms set status = 'playing', current_question_index = v_index,
      question_started_at = now(), submitted_count = 0 where id = p_room_id;
  elsif p_action = 'reveal' and v_room.status = 'playing' then
    update public.game_rooms set status = 'revealed', question_started_at = null where id = p_room_id;
  elsif p_action = 'finish' and v_room.status in ('waiting', 'revealed') then
    update public.game_rooms set status = 'finished', question_started_at = null where id = p_room_id;
  else
    raise exception 'invalid_transition';
  end if;
end;
$$;

create function public.kick_player(p_room_id uuid, p_player_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_room public.game_rooms := quiz_private.lock_host_room(p_room_id);
begin
  if v_room.status <> 'waiting' then
    raise exception 'invalid_transition';
  end if;
  update public.room_players set kicked_at = now()
    where room_id = p_room_id and player_id = p_player_id and kicked_at is null;
  if not found then
    raise exception 'not_a_player';
  end if;
  update public.game_rooms set roster_changed_at = now() where id = p_room_id;
end;
$$;

create or replace function public.join_room(p_pin text, p_nickname text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_room public.game_rooms;
  v_kicked_at timestamptz;
  v_nickname text := btrim(p_nickname);
begin
  if not exists (select from public.profiles where id = v_user and role = 'student') then
    raise exception 'student_required';
  end if;
  if coalesce(char_length(v_nickname), 0) not between 1 and 16 or v_nickname ~ '[[:cntrl:]]' then
    raise exception 'invalid_nickname';
  end if;
  select * into v_room from public.game_rooms where pin = p_pin for share;
  if not found then
    raise exception 'invalid_pin';
  end if;
  select kicked_at into v_kicked_at from public.room_players
    where room_id = v_room.id and player_id = v_user;
  if v_kicked_at is not null then
    raise exception 'player_kicked';
  elsif found then
    return v_room.id;
  elsif v_room.status <> 'waiting' then
    raise exception 'room_closed';
  end if;
  insert into public.room_players (room_id, player_id, nickname)
    values (v_room.id, v_user, v_nickname) on conflict (room_id, player_id) do nothing;
  return v_room.id;
end;
$$;

create function public.room_clock()
returns timestamptz language sql stable security invoker set search_path = ''
as $$
  select now();
$$;

-- A reconnecting student needs only an acknowledgement, never the selection
-- or its score. The caller and question are both determined by the server.
create function public.has_submitted(p_room_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.game_rooms r
    join public.questions q on q.quiz_set_id = r.quiz_set_id and q.position = r.current_question_index
    join public.submissions s on s.room_id = r.id and s.question_id = q.id
    where r.id = p_room_id and r.status = 'playing'
      and s.player_id = auth.uid() and quiz_private.is_player(r.id)
  );
$$;

create function public.get_revealed_answer(p_room_id uuid)
returns table (id uuid, prompt text, options text[], correct_index int)
language sql stable security definer set search_path = ''
as $$
  select q.id, q.prompt, q.options, q.correct_index
  from public.game_rooms r
  join public.questions q on q.quiz_set_id = r.quiz_set_id and q.position = r.current_question_index
  where r.id = p_room_id and r.status = 'revealed'
    and (quiz_private.is_player(r.id) or (r.host_id = auth.uid() and quiz_private.is_teacher()));
$$;

create or replace function public.submit_answer(p_room_id uuid, p_question_id uuid, p_selected_index int)
returns table (is_correct boolean, points int, score int, streak int)
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_room public.game_rooms;
  v_question public.questions;
  v_elapsed numeric;
  v_correct boolean;
  v_points int := 0;
  v_streak int;
begin
  -- Lock the room first, as kick_player and advance_room_state do. Updating
  -- the count needs an exclusive lock, so avoid a shared-lock upgrade race.
  select * into v_room from public.game_rooms where id = p_room_id for update;
  if not found or v_room.status <> 'playing' then
    raise exception 'room_not_playing';
  end if;
  select rp.streak into v_streak from public.room_players rp
    where rp.room_id = p_room_id and rp.player_id = v_user and rp.kicked_at is null for update;
  if not found then
    raise exception 'not_a_player';
  end if;
  select * into v_question from public.questions
    where id = p_question_id and quiz_set_id = v_room.quiz_set_id
      and position = v_room.current_question_index for share;
  if not found then
    raise exception 'question_not_active';
  end if;
  if p_selected_index is null or p_selected_index < 0 or p_selected_index >= cardinality(v_question.options) then
    raise exception 'invalid_option';
  end if;
  v_elapsed := extract(epoch from now() - v_room.question_started_at);
  if v_elapsed < 0 or v_elapsed >= v_question.time_limit_seconds then
    raise exception 'time_expired';
  end if;

  v_correct := p_selected_index = v_question.correct_index;
  if v_correct then
    -- Skipping a question breaks the streak just like a wrong answer.
    if v_streak > 0 and not exists (
      select from public.submissions s join public.questions q on q.id = s.question_id
      where s.room_id = p_room_id and s.player_id = v_user and s.is_correct
        and q.position = v_room.current_question_index - 1
    ) then
      v_streak := 0;
    end if;
    v_points := v_question.base_points + floor(500 * (v_question.time_limit_seconds - v_elapsed)
      / v_question.time_limit_seconds)::int + 100 * least(v_streak, 5);
    v_streak := v_streak + 1;
  else
    v_streak := 0;
  end if;

  -- The unique constraint rejects duplicates before any score is credited.
  insert into public.submissions (room_id, question_id, player_id, selected_index, is_correct, points)
  values (p_room_id, p_question_id, v_user, p_selected_index, v_correct, v_points);

  update public.game_rooms set submitted_count = submitted_count + 1 where id = p_room_id;

  -- Preserve the 001 RPC result shape without exposing feedback before reveal.
  return query
    update public.room_players rp set score = rp.score + v_points, streak = v_streak
    where rp.room_id = p_room_id and rp.player_id = v_user
    returning null::boolean, null::int, null::int, null::int;
end;
$$;

revoke all on function quiz_private.lock_quiz(uuid, boolean), quiz_private.lock_host_room(uuid)
  from public, anon, authenticated;
revoke all on function public.save_quiz(uuid, text, jsonb), public.delete_quiz(uuid),
  public.create_game_room(uuid), public.advance_room_state(uuid, text, int),
  public.kick_player(uuid, uuid), public.room_clock(), public.get_revealed_answer(uuid),
  public.join_room(text, text), public.submit_answer(uuid, uuid, int), public.has_submitted(uuid)
  from public, anon, authenticated;
grant execute on function public.save_quiz(uuid, text, jsonb), public.delete_quiz(uuid),
  public.create_game_room(uuid), public.advance_room_state(uuid, text, int),
  public.kick_player(uuid, uuid), public.room_clock(), public.get_revealed_answer(uuid),
  public.join_room(text, text), public.submit_answer(uuid, uuid, int), public.has_submitted(uuid)
  to authenticated;

commit;

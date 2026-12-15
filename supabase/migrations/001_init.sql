begin;

-- Roles come from this table only. Never trust user-editable Auth metadata.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'student' check (role in ('student', 'teacher')),
  created_at timestamptz not null default now()
);

create table public.quiz_sets (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  created_at timestamptz not null default now(),
  unique (id, teacher_id)
);
create index quiz_sets_teacher_idx on public.quiz_sets (teacher_id);

-- Position and answer indices are zero-based in the API.
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  quiz_set_id uuid not null references public.quiz_sets(id) on delete cascade,
  position int not null check (position >= 0),
  prompt text not null check (btrim(prompt) <> ''),
  options text[] not null check (
    array_ndims(options) = 1 and array_lower(options, 1) = 1
    and cardinality(options) between 2 and 4
    and array_position(options, null) is null and '' <> all(options)
  ),
  correct_index int not null check (correct_index >= 0 and correct_index < cardinality(options)),
  time_limit_seconds int not null default 30 check (time_limit_seconds between 5 and 300),
  unique (quiz_set_id, position)
);

create table public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  quiz_set_id uuid not null,
  host_id uuid not null default auth.uid(),
  pin text not null unique check (pin ~ '^[0-9]{6}$'),
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'finished')),
  current_question_index int not null default 0 check (current_question_index >= 0),
  question_started_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (quiz_set_id, host_id) references public.quiz_sets (id, teacher_id) on delete cascade,
  check ((status = 'playing') = (question_started_at is not null))
);
create index game_rooms_host_idx on public.game_rooms (host_id);
create index game_rooms_quiz_idx on public.game_rooms (quiz_set_id);

create table public.room_players (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  nickname text not null check (char_length(btrim(nickname)) between 1 and 16),
  score int not null default 0 check (score >= 0),
  streak int not null default 0 check (streak >= 0),
  joined_at timestamptz not null default now(),
  primary key (room_id, player_id)
);
create index room_players_player_idx on public.room_players (player_id);

create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null,
  question_id uuid not null references public.questions(id),
  player_id uuid not null,
  selected_index int not null check (selected_index between 0 and 3),
  is_correct boolean not null,
  points int not null check (points >= 0),
  submitted_at timestamptz not null default now(),
  foreign key (room_id, player_id) references public.room_players(room_id, player_id) on delete cascade,
  unique (room_id, question_id, player_id)
);
create index submissions_player_idx on public.submissions (room_id, player_id);

create schema quiz_private;
revoke all on schema quiz_private from public, anon, authenticated;
grant usage on schema quiz_private to authenticated;

create function quiz_private.create_profile()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger quiz_create_profile after insert on auth.users
for each row execute function quiz_private.create_profile();
insert into public.profiles (id) select id from auth.users on conflict do nothing;

create function quiz_private.is_teacher()
returns boolean language sql stable security invoker set search_path = ''
as $$
  select exists (select from public.profiles where id = auth.uid() and role = 'teacher');
$$;

-- Avoid recursively applying the leaderboard policy when checking membership.
create function quiz_private.is_player(p_room_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.room_players where room_id = p_room_id and player_id = auth.uid()
  );
$$;

-- The host controls progression. The server owns the clock, even on retried updates.
create function quiz_private.advance_room()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.status = old.status and new.current_question_index = old.current_question_index then
    return new;
  end if;
  if new.status = 'finished' and new.current_question_index = old.current_question_index then
    new.question_started_at := null;
  elsif new.status = 'playing' and (
    (old.status = 'waiting' and new.current_question_index = 0)
    or (old.status = 'playing' and new.current_question_index = old.current_question_index + 1)
  ) then
    if not exists (
      select from public.questions
      where quiz_set_id = new.quiz_set_id and position = new.current_question_index
    ) then
      raise exception 'missing_question';
    end if;
    new.question_started_at := now();
  else
    raise exception 'invalid_transition';
  end if;
  return new;
end;
$$;

create trigger advance_room before update of status, current_question_index on public.game_rooms
for each row execute function quiz_private.advance_room();

alter table public.profiles enable row level security;
alter table public.quiz_sets enable row level security;
alter table public.questions enable row level security;
alter table public.game_rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.submissions enable row level security;

-- Remove Supabase's default API grants before granting narrowly scoped access.
revoke all on public.profiles, public.quiz_sets, public.questions, public.game_rooms,
  public.room_players, public.submissions from public, anon, authenticated;
grant select on public.profiles, public.quiz_sets, public.questions, public.game_rooms,
  public.room_players, public.submissions to authenticated;
grant insert (id, teacher_id, title), update (title), delete on public.quiz_sets to authenticated;
grant insert, update (position, prompt, options, correct_index, time_limit_seconds), delete
  on public.questions to authenticated;
grant insert (id, quiz_set_id, host_id, pin), update (status, current_question_index)
  on public.game_rooms to authenticated;

create policy own_profile on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy own_quizzes on public.quiz_sets for all to authenticated
  using (teacher_id = (select auth.uid()) and (select quiz_private.is_teacher()))
  with check (teacher_id = (select auth.uid()) and (select quiz_private.is_teacher()));

-- Only the owning teacher can see quiz_sets through RLS. Students see no
-- question rows at all, including through joins or PostgREST embeds.
create policy own_questions on public.questions for all to authenticated
  using (exists (select from public.quiz_sets s where s.id = quiz_set_id))
  with check (exists (select from public.quiz_sets s where s.id = quiz_set_id));

create policy read_room on public.game_rooms for select to authenticated
  using ((host_id = (select auth.uid()) and (select quiz_private.is_teacher()))
    or quiz_private.is_player(id));
create policy create_room on public.game_rooms for insert to authenticated
  with check (host_id = (select auth.uid()) and (select quiz_private.is_teacher()));
create policy control_room on public.game_rooms for update to authenticated
  using (host_id = (select auth.uid()) and (select quiz_private.is_teacher()))
  with check (host_id = (select auth.uid()) and (select quiz_private.is_teacher()));

create policy read_leaderboard on public.room_players for select to authenticated
  using (exists (select from public.game_rooms r where r.id = room_id));
create policy read_answers on public.submissions for select to authenticated
  using (player_id = (select auth.uid()) or exists (
    select from public.game_rooms r where r.id = room_id and r.host_id = (select auth.uid())
  ));

-- PIN lookup and enrollment are a single operation. Refreshing a page preserves
-- the original nickname, score and streak, even after the host ends the game.
create function public.join_room(p_pin text, p_nickname text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_room public.game_rooms;
  v_nickname text := btrim(p_nickname);
begin
  if not exists (select from public.profiles where id = v_user and role = 'student') then
    raise exception 'student_required';
  end if;
  if coalesce(char_length(v_nickname), 0) not between 1 and 16 or v_nickname ~ '[[:cntrl:]]' then
    raise exception 'invalid_nickname';
  end if;
  select * into v_room from public.game_rooms where pin = p_pin for share;
  if not found or (v_room.status = 'finished' and not quiz_private.is_player(v_room.id)) then
    raise exception 'invalid_pin';
  end if;
  insert into public.room_players (room_id, player_id, nickname)
  values (v_room.id, v_user, v_nickname) on conflict (room_id, player_id) do nothing;
  return v_room.id;
end;
$$;

create function public.get_active_question(p_room_id uuid)
returns table (
  id uuid, prompt text, options text[], time_limit_seconds int,
  question_started_at timestamptz, server_time timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select q.id, q.prompt, q.options, q.time_limit_seconds, r.question_started_at, now()
  from public.game_rooms r
  join public.questions q on q.quiz_set_id = r.quiz_set_id and q.position = r.current_question_index
  where r.id = p_room_id and r.status = 'playing'
    and now() < r.question_started_at + make_interval(secs => q.time_limit_seconds)
    and (quiz_private.is_player(r.id) or (r.host_id = auth.uid() and quiz_private.is_teacher()));
$$;

create function public.submit_answer(p_room_id uuid, p_question_id uuid, p_selected_index int)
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
  -- A shared room lock blocks advancing the clock, while different players
  -- can submit concurrently. Only this player's updates need serialization.
  select * into v_room from public.game_rooms where id = p_room_id for share;
  if not found or v_room.status <> 'playing' then
    raise exception 'room_not_playing';
  end if;
  select rp.streak into v_streak from public.room_players rp
    where rp.room_id = p_room_id and rp.player_id = v_user for update;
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
    v_points := 1000 + floor(500 * (v_question.time_limit_seconds - v_elapsed)
      / v_question.time_limit_seconds)::int + 100 * least(v_streak, 5);
    v_streak := v_streak + 1;
  else
    v_streak := 0;
  end if;

  -- The unique constraint rejects duplicates before any score is credited.
  insert into public.submissions (room_id, question_id, player_id, selected_index, is_correct, points)
  values (p_room_id, p_question_id, v_user, p_selected_index, v_correct, v_points);

  return query
    update public.room_players rp set score = rp.score + v_points, streak = v_streak
    where rp.room_id = p_room_id and rp.player_id = v_user
    returning v_correct, v_points, rp.score, rp.streak;
end;
$$;

revoke all on all functions in schema quiz_private from public, anon, authenticated;
grant execute on function quiz_private.is_teacher(), quiz_private.is_player(uuid) to authenticated;
revoke all on function public.join_room(text, text), public.get_active_question(uuid),
  public.submit_answer(uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.join_room(text, text), public.get_active_question(uuid),
  public.submit_answer(uuid, uuid, int) to authenticated;

alter publication supabase_realtime add table public.game_rooms, public.room_players;

commit;

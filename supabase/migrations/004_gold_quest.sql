begin;

-- A gold room has one timed game. The start timestamp also satisfies the
-- original game_rooms clock constraint, but is not a classic question start.
alter table public.game_rooms
  add column game_mode text not null default 'classic' check (game_mode in ('classic', 'gold_quest')),
  add column duration_sec int not null default 300 check (duration_sec between 60 and 3600),
  add column allow_steal_swap boolean not null default true,
  add column ends_at timestamptz,
  add constraint gold_clock check (case when game_mode = 'gold_quest'
    then status <> 'revealed' and (status <> 'playing' or ends_at is not null)
    else ends_at is null end);
create index active_gold_deadlines on public.game_rooms(ends_at)
  where game_mode = 'gold_quest' and status = 'playing';

drop trigger record_round on public.game_rooms;
create trigger record_round
after insert or update of status, current_question_index, question_started_at on public.game_rooms
for each row when (new.game_mode = 'classic' and new.status = 'playing')
execute function quiz_private.record_round();

alter table public.room_players
  add column gold int not null default 0 check (gold between 0 and 999999999),
  add column correct_count int not null default 0 check (correct_count >= 0),
  add column wrong_count int not null default 0 check (wrong_count >= 0);

-- The game_rooms SELECT policy already requires the host or a non-kicked member.
-- Leave the classic leaderboard hidden during each question.
create policy read_gold_leaderboard on public.room_players for select to authenticated
  using (kicked_at is null and exists (
    select from public.game_rooms r where r.id = room_players.room_id and r.game_mode = 'gold_quest'
  ));

create table public.room_events (
  id uuid primary key,
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  kind text not null check (kind in ('gold', 'triple', 'steal', 'swap')),
  actor_player_id uuid not null,
  actor_nickname text not null,
  target_player_id uuid,
  target_nickname text,
  gold_delta int not null,
  foreign key (room_id, actor_player_id) references public.room_players(room_id, player_id) on delete cascade,
  foreign key (room_id, target_player_id) references public.room_players(room_id, player_id) on delete cascade,
  check ((kind in ('steal', 'swap')) = (target_player_id is not null))
);
create index room_events_recent on public.room_events(room_id, created_at desc);
alter table public.room_events enable row level security;
revoke all on public.room_events from public, anon, authenticated;
grant select on public.room_events to authenticated;
create policy read_gold_events on public.room_events for select to authenticated
  using (exists (
    select from public.game_rooms r where r.id = room_events.room_id and r.game_mode = 'gold_quest'
  ));
alter publication supabase_realtime add table public.room_events;

-- Never publish the next questions or unrevealed rewards. Each player has
-- exactly one current turn. A new UUID prevents replay even on a one-item quiz.
create table quiz_private.gold_turns (
  room_id uuid not null,
  player_id uuid not null,
  attempt_id uuid not null default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  queue uuid[] not null,
  status text not null default 'question' check (status in ('question', 'pending', 'awaiting_target', 'resolved')),
  offer_id uuid,
  chests jsonb check (jsonb_array_length(chests) = 3),
  selected_index int check (selected_index between 0 and 2),
  primary key (room_id, player_id),
  foreign key (room_id, player_id) references public.room_players(room_id, player_id) on delete cascade
);
alter table quiz_private.gold_turns enable row level security;
revoke all on quiz_private.gold_turns from public, anon, authenticated;

-- Keep the original classic implementations behind mode-checked entry points.
alter function public.advance_room_state(uuid, text, int) set schema quiz_private;
alter function public.submit_answer(uuid, uuid, int) set schema quiz_private;
alter function public.get_player_summary(uuid) set schema quiz_private;
alter function public.get_room_report(uuid) set schema quiz_private;
revoke all on function quiz_private.advance_room_state(uuid, text, int),
  quiz_private.submit_answer(uuid, uuid, int), quiz_private.get_player_summary(uuid),
  quiz_private.get_room_report(uuid) from public, anon, authenticated;

create function quiz_private.require_classic(p_room_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if exists (select from public.game_rooms where id = p_room_id and game_mode <> 'classic'
      and (host_id = auth.uid() or quiz_private.is_player(id))) then
    raise exception 'invalid_mode';
  end if;
end;
$$;

create function public.advance_room_state(p_room_id uuid, p_action text, p_expected_index int)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform quiz_private.require_classic(p_room_id);
  perform quiz_private.advance_room_state(p_room_id, p_action, p_expected_index);
end;
$$;

create function public.submit_answer(p_room_id uuid, p_question_id uuid, p_selected_index int)
returns table (is_correct boolean, points int, score int, streak int)
language plpgsql security definer set search_path = ''
as $$
begin
  perform quiz_private.require_classic(p_room_id);
  return query select * from quiz_private.submit_answer(p_room_id, p_question_id, p_selected_index);
end;
$$;

create function public.get_player_summary(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform quiz_private.require_classic(p_room_id);
  return quiz_private.get_player_summary(p_room_id);
end;
$$;

create or replace function public.get_active_question(p_room_id uuid)
returns table (id uuid, prompt text, options text[], time_limit_seconds int,
  question_started_at timestamptz, server_time timestamptz)
language sql stable security definer set search_path = ''
as $$
  select q.id, q.prompt, q.options, q.time_limit_seconds, r.question_started_at, now()
  from public.game_rooms r
  join public.questions q on q.quiz_set_id = r.quiz_set_id and q.position = r.current_question_index
  where r.id = p_room_id and r.game_mode = 'classic' and r.status = 'playing'
    and now() < r.question_started_at + make_interval(secs => q.time_limit_seconds)
    and (quiz_private.is_player(r.id) or (r.host_id = auth.uid() and quiz_private.is_teacher()));
$$;

create function public.get_room_report(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room_id
    and host_id = auth.uid() and quiz_private.is_teacher();
  if not found then raise exception 'not_host'; end if;
  if r.game_mode = 'classic' then return quiz_private.get_room_report(p_room_id); end if;
  if r.status <> 'finished' then raise exception 'room_not_finished'; end if;

  return jsonb_build_object(
    'game_mode', r.game_mode, 'room_id', r.id, 'pin', r.pin,
    'title', (select title from public.quiz_sets where id = r.quiz_set_id),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'player_id', player_id, 'nickname', nickname, 'gold', gold,
        'correct_count', correct_count, 'wrong_count', wrong_count
      ) order by gold desc, joined_at, player_id)
      from public.room_players where room_id = r.id and kicked_at is null
    ), '[]'::jsonb)
  );
end;
$$;

create function public.create_gold_room(p_quiz_set_id uuid, p_duration_sec int, p_allow_steal_swap boolean)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_pin text;
begin
  if p_duration_sec is null or p_duration_sec not between 60 and 3600 then
    raise exception 'invalid_duration';
  end if;
  -- Reuse the teacher, quiz, uniqueness and PIN checks, all in one transaction.
  v_pin := public.create_game_room(p_quiz_set_id);
  update public.game_rooms set game_mode = 'gold_quest', duration_sec = p_duration_sec,
    allow_steal_swap = coalesce(p_allow_steal_swap, true) where pin = v_pin;
  return v_pin;
end;
$$;

create function public.start_gold_quest(p_room_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_host_room(p_room_id);
  v_start timestamptz := clock_timestamp();
begin
  if r.game_mode <> 'gold_quest' then raise exception 'invalid_mode'; end if;
  if r.status <> 'waiting' then raise exception 'invalid_transition'; end if;
  update public.game_rooms set status = 'playing', question_started_at = v_start,
    ends_at = v_start + make_interval(secs => r.duration_sec) where id = r.id;
end;
$$;

create function public.finish_gold_quest(p_room_id uuid, p_early boolean default false)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms;
  v_host boolean;
begin
  select * into r from public.game_rooms where id = p_room_id for update;
  v_host := coalesce(r.host_id = auth.uid() and quiz_private.is_teacher(), false);
  if not v_host and (p_early is true or not quiz_private.is_player(p_room_id)) then
    raise exception 'not_host';
  end if;
  if r.game_mode <> 'gold_quest' then raise exception 'invalid_mode'; end if;
  if r.status = 'finished' then return; end if;
  if p_early is not true and (r.ends_at is null or clock_timestamp() < r.ends_at) then
    raise exception 'time_remaining';
  end if;
  update public.game_rooms set status = 'finished', question_started_at = null,
    ends_at = case when r.ends_at is not null then least(clock_timestamp(), r.ends_at) end
    where id = r.id;
end;
$$;

-- Serialize all game actions on the room before reading the clock or balances.
-- This also orders simultaneous opposing swaps and host termination.
create function quiz_private.lock_gold_player(p_room_id uuid, p_resume boolean)
returns public.game_rooms language plpgsql security invoker set search_path = ''
as $$
declare
  r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room_id for update;
  if not found or not quiz_private.is_player(p_room_id)
    or not exists (select from public.profiles where id = auth.uid() and role = 'student') then
    raise exception 'not_a_player';
  end if;
  if r.game_mode <> 'gold_quest' then raise exception 'invalid_mode'; end if;
  if p_resume and r.status = 'finished' then return r; end if;
  if r.status <> 'playing' then raise exception 'room_not_playing'; end if;
  if clock_timestamp() >= r.ends_at then
    if not p_resume then raise exception 'time_expired'; end if;
    perform public.finish_gold_quest(r.id);
    r.status := 'finished';
  end if;
  return r;
end;
$$;

create function public.get_next_gold_question(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_gold_player(p_room_id, true);
  t quiz_private.gold_turns;
  v_queue uuid[];
begin
  if r.status = 'finished' then return jsonb_build_object('state', 'finished'); end if;
  select * into t from quiz_private.gold_turns where room_id = r.id and player_id = auth.uid();
  if t.status = 'pending' then
    return jsonb_build_object('state', 'choose_chest', 'status', t.status, 'offer_id', t.offer_id);
  elsif t.status = 'awaiting_target' then
    return jsonb_build_object('state', 'pick_target', 'status', t.status,
      'offer_id', t.offer_id, 'selected_index', t.selected_index, 'chests', t.chests);
  end if;
  if t.status is distinct from 'question' then
    v_queue := t.queue;
    if coalesce(cardinality(v_queue), 0) = 0 then
      -- Shuffle one complete cycle at a time. Avoid repeats across cycle boundaries.
      select array_agg(id order by random()) into v_queue
        from public.questions where quiz_set_id = r.quiz_set_id;
      if v_queue is null then raise exception 'missing_question'; end if;
      if cardinality(v_queue) > 1 and v_queue[1] = t.question_id then
        v_queue := array_append(v_queue[2:], v_queue[1]);
      end if;
    end if;
    insert into quiz_private.gold_turns (room_id, player_id, question_id, queue)
    values (r.id, auth.uid(), v_queue[1], v_queue[2:])
    on conflict (room_id, player_id) do update set
      attempt_id = excluded.attempt_id, question_id = excluded.question_id, queue = excluded.queue,
      status = 'question', offer_id = null, selected_index = null, chests = null
    returning * into t;
  end if;
  return (select jsonb_build_object('state', 'question', 'attempt_id', t.attempt_id,
    'prompt', prompt, 'options', options) from public.questions where id = t.question_id);
end;
$$;

-- Precommit hidden rewards when grading. At least one fixed-amount chest
-- is guaranteed. Solo players cannot draw a target action.
create function quiz_private.draw_chests(p_multiplayer boolean, p_has_gold boolean)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_chests jsonb := '[]';
  v_guaranteed int := floor(random() * 3);
  v_roll float;
  v_kind text;
  v_amount int;
begin
  for i in 0..2 loop
    v_roll := random();
    v_kind := case
      when i = v_guaranteed then 'gold'
      when v_roll < 0.20 and p_multiplayer then 'steal'
      when v_roll >= 0.20 and v_roll < 0.35 and p_multiplayer then 'swap'
      when v_roll >= 0.35 and v_roll < 0.50 and p_has_gold then 'triple'
      else 'gold' end;
    v_amount := case v_kind when 'gold' then 50 * (1 + floor(random() * 4)::int)
      when 'steal' then 150 else 0 end;
    v_chests := v_chests || jsonb_build_object('kind', v_kind, 'amount', v_amount);
  end loop;
  return v_chests;
end;
$$;

create function public.submit_gold_answer(p_room_id uuid, p_attempt_id uuid, p_selected_index int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_gold_player(p_room_id, false);
  q public.questions;
  v_correct boolean;
  v_offer uuid;
  v_has_gold boolean;
  v_multiplayer boolean;
begin
  select questions.* into q from quiz_private.gold_turns t
    join public.questions on questions.id = t.question_id and questions.quiz_set_id = r.quiz_set_id
    where t.room_id = r.id and t.player_id = auth.uid() and t.status = 'question'
      and t.attempt_id = p_attempt_id;
  if not found then raise exception 'stale_attempt'; end if;
  if p_selected_index is null or p_selected_index < 0 or p_selected_index >= cardinality(q.options) then
    raise exception 'invalid_option';
  end if;
  v_correct := p_selected_index = q.correct_index;
  update public.room_players set correct_count = correct_count + v_correct::int,
    wrong_count = wrong_count + (not v_correct)::int
    where room_id = r.id and player_id = auth.uid()
    returning gold > 0 into v_has_gold;
  if v_correct then
    v_offer := gen_random_uuid();
    v_multiplayer := r.allow_steal_swap and exists (select from public.room_players
      where room_id = r.id and player_id <> auth.uid() and kicked_at is null);
  end if;
  update quiz_private.gold_turns set status = case when v_correct then 'pending' else 'resolved' end,
    offer_id = v_offer, chests = case when v_correct then quiz_private.draw_chests(v_multiplayer, v_has_gold) end
    where room_id = r.id and player_id = auth.uid();
  return jsonb_build_object('is_correct', v_correct, 'offer_id', v_offer);
end;
$$;

-- Called only under the room lock. The single-use offer UUID doubles as
-- the event key. Record the actual (capped) delta, with its sign for swaps.
create function quiz_private.pay_chest(t quiz_private.gold_turns, p_target uuid)
returns int language plpgsql security invoker set search_path = ''
as $$
declare
  v_reward jsonb := t.chests -> t.selected_index;
  v_kind text := v_reward ->> 'kind';
  v_amount int := (v_reward ->> 'amount')::int;
  v_limit constant int := 999999999;
  actor public.room_players;
  target public.room_players;
  v_delta int;
begin
  select * into strict actor from public.room_players
    where room_id = t.room_id and player_id = t.player_id and kicked_at is null;
  if v_kind in ('swap', 'steal') then
    select * into target from public.room_players
      where room_id = t.room_id and player_id = p_target and player_id <> t.player_id and kicked_at is null;
    if not found then raise exception 'invalid_target'; end if;
    v_delta := case when v_kind = 'swap' then target.gold - actor.gold
      else least(v_amount, target.gold, v_limit - actor.gold) end;
    update public.room_players set gold = gold - v_delta
      where room_id = t.room_id and player_id = target.player_id;
  else
    v_delta := least(v_limit - actor.gold,
      case when v_kind = 'triple' then 2 * actor.gold else v_amount end);
  end if;
  update public.room_players set gold = gold + v_delta
    where room_id = t.room_id and player_id = t.player_id;
  update quiz_private.gold_turns set status = 'resolved', selected_index = t.selected_index
    where room_id = t.room_id and player_id = t.player_id;
  insert into public.room_events (id, room_id, kind, actor_player_id, actor_nickname,
      target_player_id, target_nickname, gold_delta)
    values (t.offer_id, t.room_id, v_kind, t.player_id, actor.nickname,
      target.player_id, target.nickname, v_delta);
  return v_delta;
end;
$$;

create function public.open_gold_chest(p_room_id uuid, p_offer_id uuid, p_chest_index int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_gold_player(p_room_id, false);
  t quiz_private.gold_turns;
  v_delta int := 0;
begin
  if p_chest_index is null or p_chest_index not between 0 and 2 then raise exception 'invalid_option'; end if;
  select * into t from quiz_private.gold_turns where room_id = r.id
    and player_id = auth.uid() and offer_id = p_offer_id and
      (status = 'pending' or (status = 'awaiting_target' and selected_index = p_chest_index));
  if not found then raise exception 'stale_offer'; end if;
  t.selected_index := p_chest_index;
  if t.chests -> p_chest_index ->> 'kind' in ('steal', 'swap') then
    if not r.allow_steal_swap then raise exception 'invalid_target'; end if;
    t.status := 'awaiting_target';
    update quiz_private.gold_turns set status = t.status, selected_index = t.selected_index
      where room_id = r.id and player_id = auth.uid();
  else
    v_delta := quiz_private.pay_chest(t, null);
    t.status := 'resolved';
  end if;
  return jsonb_build_object('offer_id', t.offer_id, 'status', t.status, 'selected_index', t.selected_index,
    'chests', t.chests, 'gold_delta', v_delta);
end;
$$;

create function public.resolve_chest_target(p_room_id uuid, p_offer_id uuid, p_target_player_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_gold_player(p_room_id, false);
  t quiz_private.gold_turns;
begin
  select * into t from quiz_private.gold_turns where room_id = r.id and player_id = auth.uid()
    and offer_id = p_offer_id and status = 'awaiting_target';
  if not found or not r.allow_steal_swap then raise exception 'stale_offer'; end if;
  return jsonb_build_object('gold_delta', quiz_private.pay_chest(t, p_target_player_id));
end;
$$;

revoke all on function quiz_private.require_classic(uuid), quiz_private.lock_gold_player(uuid, boolean),
  quiz_private.draw_chests(boolean, boolean), quiz_private.pay_chest(quiz_private.gold_turns, uuid)
  from public, anon, authenticated;
revoke all on function public.advance_room_state(uuid, text, int), public.submit_answer(uuid, uuid, int),
  public.get_player_summary(uuid), public.get_room_report(uuid), public.create_gold_room(uuid, int, boolean),
  public.start_gold_quest(uuid), public.finish_gold_quest(uuid, boolean), public.get_next_gold_question(uuid),
  public.submit_gold_answer(uuid, uuid, int), public.open_gold_chest(uuid, uuid, int),
  public.resolve_chest_target(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.advance_room_state(uuid, text, int), public.submit_answer(uuid, uuid, int),
  public.get_player_summary(uuid), public.get_room_report(uuid), public.create_gold_room(uuid, int, boolean),
  public.start_gold_quest(uuid), public.finish_gold_quest(uuid, boolean), public.get_next_gold_question(uuid),
  public.submit_gold_answer(uuid, uuid, int), public.open_gold_chest(uuid, uuid, int),
  public.resolve_chest_target(uuid, uuid, uuid) to authenticated;

-- Online clients finalize at zero. If pg_cron is enabled, also clean up rooms
-- where everyone disconnected. All player RPCs enforce the exact deadline.
do $job$
begin
  if exists (select from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('quizpop-expire-gold-rooms', '* * * * *', $cleanup$
      update public.game_rooms set status = 'finished', question_started_at = null
      where game_mode = 'gold_quest' and status = 'playing' and ends_at <= now()
    $cleanup$);
  end if;
end;
$job$;

commit;

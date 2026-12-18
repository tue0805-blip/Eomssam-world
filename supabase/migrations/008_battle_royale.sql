begin;

-- Some installations already have the 007 masking helper. Keep that version
-- (including its ownership and ACLs) intact when upgrading from either baseline.
do $migration$
begin
  if to_regprocedure('public.mask_name_with_o(text)') is null then
    execute $ddl$
      create function public.mask_name_with_o(text)
      returns text language sql immutable strict set search_path = ''
      as $mask$
        select case when char_length($1) <= 1 then 'O'
          when char_length($1) = 2 then left($1, 1) || 'O'
          else left($1, 1) || repeat('O', char_length($1) - 2) || right($1, 1) end
      $mask$
    $ddl$;
    revoke all on function public.mask_name_with_o(text) from public, anon, authenticated;
    grant execute on function public.mask_name_with_o(text) to authenticated;
  end if;
end;
$migration$;

alter table public.game_rooms
  drop constraint game_rooms_game_mode_check,
  add constraint game_rooms_game_mode_check check (game_mode in ('classic', 'gold_quest', 'battle_royale')),
  add column starting_energy int not null default 5 check (starting_energy between 1 and 10),
  add column battle_round int not null default 0 check (battle_round >= 0),
  add column battle_phase text not null default 'lobby'
    check (battle_phase in ('lobby', 'matchup', 'question', 'round_result', 'finished')),
  add column round_started_at timestamptz,
  add column round_ends_at timestamptz;

-- Keep (room_id, player_id) and its FKs. Match participants use an opaque
-- per-room UUID, never the student's auth.users ID.
alter table public.room_players
  add column if not exists id uuid not null default gen_random_uuid(),
  add column energy int not null default 5 check (energy between 0 and 10),
  add column is_eliminated boolean not null default false,
  add column eliminated_round int check (eliminated_round > 0),
  add column bye_count int not null default 0 check (bye_count >= 0),
  add column battle_wins int not null default 0 check (battle_wins >= 0),
  add column battle_losses int not null default 0 check (battle_losses >= 0);
create unique index if not exists room_players_id_key on public.room_players(id);

create table public.battle_matches (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  round_number int not null check (round_number > 0),
  question_id uuid not null references public.questions(id),
  player1_id uuid not null references public.room_players(id) on delete cascade,
  player2_id uuid references public.room_players(id) on delete cascade,
  is_bye boolean not null default false,
  p1_selected_index int, p1_is_correct boolean, p1_elapsed_ms int, p1_submitted_at timestamptz,
  p2_selected_index int, p2_is_correct boolean, p2_elapsed_ms int, p2_submitted_at timestamptz,
  winner_player_id uuid references public.room_players(id),
  outcome text check (outcome in ('p1_win', 'p2_win', 'both_wrong', 'draw', 'bye', 'sudden_death')),
  status text not null default 'pending' check (status in ('pending', 'resolved')),
  created_at timestamptz not null default now(),
  check (is_bye = (player2_id is null) and player1_id is distinct from player2_id),
  check (winner_player_id is null or winner_player_id = player1_id or winner_player_id is not distinct from player2_id),
  check ((status = 'resolved') = (outcome is not null)),
  unique (room_id, round_number, player1_id),
  unique (room_id, round_number, player2_id)
);
create unique index battle_one_bye on public.battle_matches(room_id, round_number) where is_bye;
create index battle_questions on public.battle_matches(room_id, question_id, round_number);

alter table public.battle_matches enable row level security;
revoke all on public.battle_matches from public, anon, authenticated;
-- Selected indices combined with correctness would expose the answer key.
-- Use the same safe projection for PostgREST and Realtime.
grant select (id, room_id, round_number, question_id, player1_id, player2_id, is_bye,
  p1_elapsed_ms, p1_submitted_at, p2_elapsed_ms, p2_submitted_at,
  winner_player_id, outcome, status, created_at) on public.battle_matches to authenticated;
create policy read_battle_matches on public.battle_matches for select to authenticated
  using (exists (select from public.game_rooms r
    where r.id = battle_matches.room_id and r.game_mode = 'battle_royale'));
-- Filter at the publication too, before the change reaches Realtime.
alter publication supabase_realtime add table public.battle_matches
  (id, room_id, round_number, question_id, player1_id, player2_id, is_bye,
   p1_elapsed_ms, p1_submitted_at, p2_elapsed_ms, p2_submitted_at,
   winner_player_id, outcome, status, created_at);

-- Do not let the legacy lobby or final leaderboard bypass masked battle names.
-- The host retains access to their own roster.
create policy hide_battle_opponents on public.room_players as restrictive for select to authenticated
  using (player_id = auth.uid() or not exists (
    select from public.game_rooms r where r.id = room_players.room_id
      and r.game_mode = 'battle_royale' and r.host_id <> auth.uid()
  ));

-- Gold events still require a real actor. Battle announcements belong to the room.
alter table public.room_events
  drop constraint room_events_kind_check,
  add constraint room_events_kind_check check (kind in ('gold', 'triple', 'steal', 'swap', 'battle_round', 'battle_final')),
  add column message text,
  add column round_number int,
  alter column actor_player_id drop not null,
  add constraint room_event_actor check (
    case when kind in ('battle_round', 'battle_final') then
      actor_player_id is null and gold_delta = 0 and message is not null
        and round_number is not null and round_number > 0
    else actor_player_id is not null end
  );
create policy read_battle_events on public.room_events for select to authenticated
  using (exists (select from public.game_rooms r
    where r.id = room_events.room_id and r.game_mode = 'battle_royale'));

create function quiz_private.lock_battle_room(p_room_id uuid)
returns public.game_rooms language plpgsql security invoker set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_host_room(p_room_id);
begin
  if r.game_mode <> 'battle_royale' then raise exception 'invalid_mode'; end if;
  return r;
end;
$$;

create function public.create_battle_royale_room(p_quiz_set_id uuid, p_starting_energy int default 5)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  room_pin text;
begin
  if p_starting_energy is null or p_starting_energy not between 1 and 10 then
    raise exception 'invalid_energy';
  end if;
  room_pin := public.create_game_room(p_quiz_set_id);
  update public.game_rooms set game_mode = 'battle_royale', starting_energy = p_starting_energy
    where pin = room_pin and host_id = auth.uid();
  return room_pin;
end;
$$;

-- Extend the existing trigger in place, so XP is still settled exactly once.
create or replace function quiz_private.award_xp_on_room_finish()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.game_mode = 'battle_royale' and new.battle_round = 0 then
    return new; -- Cancelling before the first question earns no XP.
  end if;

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

create function public.finish_battle_royale_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_battle_room(p_room_id);
begin
  if r.status = 'finished' then return; end if;
  if r.battle_phase = 'question' then
    -- Never leave an answered match unscored or cut off the grace period.
    perform public.resolve_battle_round(p_room_id);
    if exists (select from public.game_rooms where id = r.id and status = 'finished') then return; end if;
  elsif r.battle_phase = 'matchup' then
    -- Cancelling an unplayed pairing must not consume a bye or count a round.
    update public.room_players set bye_count = bye_count - 1
      where id in (select player1_id from public.battle_matches
        where room_id = r.id and round_number = r.battle_round and is_bye);
    delete from public.battle_matches where room_id = r.id and round_number = r.battle_round;
    r.battle_round := r.battle_round - 1;
  end if;
  update public.game_rooms set status = 'finished', battle_phase = 'finished',
    battle_round = r.battle_round, question_started_at = null
    where id = r.id;
end;
$$;

create function quiz_private.announce_battle_final(p_room_id uuid, p_round int)
returns void language sql security invoker set search_path = ''
as $$
  insert into public.room_events
    (id, room_id, created_at, kind, actor_nickname, gold_delta, round_number, message)
  select gen_random_uuid(), p_room_id, now(), 'battle_final', '시스템', 0, p_round,
    '최후의 2인! 결승 SHOWDOWN 시작! ' ||
    string_agg(public.mask_name_with_o(nickname), ' VS ' order by id)
  from public.room_players
  where room_id = p_room_id and kicked_at is null and not is_eliminated and energy > 0;
$$;

create function public.prepare_next_battle_round(p_room_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_battle_room(p_room_id);
  n int;
  next_round int := r.battle_round + 1;
  question_count int;
  q public.questions;
  bye_id uuid;
  players uuid[];
  swap_index int;
  tmp uuid;
begin
  if r.status <> 'playing' or r.battle_phase not in ('lobby', 'round_result') then
    raise exception 'invalid_transition';
  end if;
  select count(*) into n from public.room_players
    where room_id = r.id and kicked_at is null and not is_eliminated and energy > 0;
  if n <= 1 then
    perform public.finish_battle_royale_room(r.id);
    return;
  end if;

  -- Shuffle without replacement within a cycle. Avoid the previous question
  -- even at a cycle boundary unless the quiz has just one question.
  select count(*) into question_count from public.questions where quiz_set_id = r.quiz_set_id;
  if question_count = 0 then raise exception 'missing_question'; end if;
  select * into q from public.questions candidate
    where candidate.quiz_set_id = r.quiz_set_id
      and (r.battle_round = 0 or question_count = 1 or candidate.position <> r.current_question_index)
      and not exists (
        select from public.battle_matches m where m.room_id = r.id
          and m.question_id = candidate.id
          and m.round_number > (r.battle_round / question_count) * question_count
      )
    order by random() limit 1;
  if not found then raise exception 'missing_question'; end if;

  if n % 2 = 1 then
    -- With only three players, the bye determines the only pair. Among
    -- equally eligible players avoid leaving a previous pair together.
    select p.id into bye_id from public.room_players p
      where p.room_id = r.id and p.kicked_at is null and not p.is_eliminated and p.energy > 0
      order by p.bye_count, (n = 3 and exists (
        select from public.battle_matches prev
          join public.room_players a on a.id = prev.player1_id
          join public.room_players b on b.id = prev.player2_id
        where prev.room_id = r.id and prev.round_number = r.battle_round
          and p.id not in (a.id,b.id) and not a.is_eliminated and not b.is_eliminated
      )), random() limit 1;
    update public.room_players set bye_count = bye_count + 1 where id = bye_id;
    insert into public.battle_matches(room_id, round_number, question_id, player1_id, is_bye)
      values (r.id, next_round, q.id, bye_id, true);
  end if;
  select array_agg(id order by random()) into players from public.room_players
    where room_id = r.id and kicked_at is null and not is_eliminated
      and energy > 0 and id is distinct from bye_id;
  n := cardinality(players);

  -- Each previous opponent is unique. Swapping one endpoint of a repeated
  -- pair with any other pair breaks the repeat without creating a new one.
  if n >= 4 then
    for i in 1..n by 2 loop
      if exists (select from public.battle_matches m
        where m.room_id = r.id and m.round_number = r.battle_round
          and m.player1_id in (players[i], players[i+1])
          and m.player2_id in (players[i], players[i+1])) then
        swap_index := case when i+3 <= n then i+3 else 2 end;
        tmp := players[i+1];
        players[i+1] := players[swap_index];
        players[swap_index] := tmp;
      end if;
    end loop;
  end if;
  insert into public.battle_matches(room_id, round_number, question_id, player1_id, player2_id)
    select r.id, next_round, q.id, players[i], players[i+1] from generate_series(1, n, 2) i;

  update public.game_rooms set battle_round = next_round, battle_phase = 'matchup',
    current_question_index = q.position, round_started_at = null, round_ends_at = null, submitted_count = 0
    where id = r.id;
  if next_round = 1 and n = 2 and bye_id is null then
    perform quiz_private.announce_battle_final(r.id, next_round);
  end if;
end;
$$;

create function public.start_battle_royale_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_battle_room(p_room_id);
begin
  if r.status <> 'waiting' or r.battle_phase <> 'lobby' then raise exception 'invalid_transition'; end if;
  if (select count(*) from public.room_players where room_id = r.id and kicked_at is null) < 2 then
    raise exception 'not_enough_players';
  end if;
  update public.room_players set energy = r.starting_energy, is_eliminated = false,
    eliminated_round = null, bye_count = 0, score = 0, battle_wins = 0, battle_losses = 0,
    correct_count = 0, wrong_count = 0
    where room_id = r.id and kicked_at is null;
  -- 001 requires a non-null question_started_at throughout 'playing'.
  -- Only the round_* clocks below are authoritative for battle submissions.
  update public.game_rooms set status = 'playing', question_started_at = now(), battle_round = 0
    where id = r.id;
  perform public.prepare_next_battle_round(r.id);
end;
$$;

create function public.begin_battle_question(p_room_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_battle_room(p_room_id);
  duration int;
begin
  if r.status <> 'playing' or r.battle_phase <> 'matchup' then raise exception 'invalid_transition'; end if;
  select time_limit_seconds into duration from public.questions
    where quiz_set_id = r.quiz_set_id and position = r.current_question_index;
  if not found then raise exception 'missing_question'; end if;
  update public.game_rooms set battle_phase = 'question', question_started_at = now(),
    round_started_at = now(), round_ends_at = now() + make_interval(secs => duration)
    where id = r.id;
end;
$$;
create function public.submit_battle_answer(p_room_id uuid, p_match_id uuid, p_selected_index int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms;
  me public.room_players;
  m public.battle_matches;
  q public.questions;
  elapsed int;
  correct boolean;
  complete boolean;
begin
  -- Serialize with the teacher's close and the other player's submission.
  select * into r from public.game_rooms where id = p_room_id for update;
  if not found or r.game_mode <> 'battle_royale' then raise exception 'invalid_mode'; end if;
  perform quiz_private.approved_player_name();
  select * into me from public.room_players
    where room_id = r.id and player_id = auth.uid() and kicked_at is null;
  if not found then raise exception 'not_a_player'; end if;
  if me.is_eliminated or me.energy <= 0 then raise exception 'player_eliminated'; end if;
  if r.status <> 'playing' or r.battle_phase <> 'question' then raise exception 'invalid_transition'; end if;
  if now() < r.round_started_at or now() > r.round_ends_at + interval '1 second' then
    raise exception 'time_expired';
  end if;
  select * into m from public.battle_matches
    where id = p_match_id and room_id = r.id and round_number = r.battle_round
      and status = 'pending' and me.id in (player1_id, player2_id)
    for update;
  if not found then raise exception 'invalid_match'; end if;
  if (me.id = m.player1_id and m.p1_submitted_at is not null)
    or (me.id = m.player2_id and m.p2_submitted_at is not null) then
    raise exception 'already_submitted';
  end if;

  select * into q from public.questions where id = m.question_id;
  if p_selected_index is null or p_selected_index < 0 or p_selected_index >= cardinality(q.options) then
    raise exception 'invalid_option';
  end if;
  elapsed := greatest(0, floor(extract(epoch from (now() - r.round_started_at)) * 1000)::int);
  correct := p_selected_index = q.correct_index;
  if me.id = m.player1_id then
    update public.battle_matches set p1_selected_index = p_selected_index, p1_is_correct = correct,
      p1_elapsed_ms = elapsed, p1_submitted_at = now() where id = m.id;
    complete := m.is_bye or m.p2_submitted_at is not null;
  else
    update public.battle_matches set p2_selected_index = p_selected_index, p2_is_correct = correct,
      p2_elapsed_ms = elapsed, p2_submitted_at = now() where id = m.id;
    complete := m.p1_submitted_at is not null;
  end if;
  update public.room_players set correct_count = correct_count + correct::int,
    wrong_count = wrong_count + (not correct)::int where id = me.id;
  update public.game_rooms set submitted_count = submitted_count + 1 where id = r.id;
  return jsonb_build_object('submitted', true, 'elapsed_ms', elapsed, 'match_complete', complete,
    'all_submitted', complete and not exists (
      select from public.battle_matches b where b.room_id = r.id and b.round_number = r.battle_round
        and (b.p1_submitted_at is null or (not b.is_bye and b.p2_submitted_at is null))
    ));
end;
$$;

create function public.resolve_battle_round(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_battle_room(p_room_id);
  m public.battle_matches;
  verdict text;
  winner uuid;
  survivors int;
  eliminated int := 0;
  sudden boolean;
  champion uuid;
begin
  if r.status <> 'playing' or r.battle_phase <> 'question' then raise exception 'invalid_transition'; end if;
  if now() <= r.round_ends_at + interval '1 second' and exists (
    select from public.battle_matches where room_id = r.id and round_number = r.battle_round
      and (p1_submitted_at is null or (not is_bye and p2_submitted_at is null))
  ) then raise exception 'round_still_open'; end if;

  for m in select * from public.battle_matches
    where room_id = r.id and round_number = r.battle_round and status = 'pending' for update
  loop
    winner := null;
    if m.is_bye then
      verdict := 'bye';
      if m.p1_is_correct then
        update public.room_players set score = score + 50 where id = m.player1_id;
      end if;
    elsif m.p1_is_correct is not true and m.p2_is_correct is not true then
      verdict := 'both_wrong';
      update public.room_players set energy = energy - 1
        where id in (m.player1_id, m.player2_id);
    elsif m.p1_is_correct and m.p2_is_correct and m.p1_elapsed_ms = m.p2_elapsed_ms then
      verdict := 'draw';
    else
      if m.p1_is_correct and (m.p2_is_correct is not true or m.p1_elapsed_ms < m.p2_elapsed_ms) then
        verdict := 'p1_win';
        winner := m.player1_id;
      else
        verdict := 'p2_win';
        winner := m.player2_id;
      end if;
      update public.room_players set battle_wins = battle_wins + 1, score = score + 100
        where id = winner;
      update public.room_players set energy = energy - 1, battle_losses = battle_losses + 1
        where id in (m.player1_id, m.player2_id) and id <> winner;
    end if;
    update public.battle_matches set status = 'resolved', outcome = verdict, winner_player_id = winner
      where id = m.id;
  end loop;

  select count(*) into survivors from public.room_players
    where room_id = r.id and kicked_at is null and not is_eliminated and energy > 0;
  sudden := survivors = 0;
  if sudden then
    -- Only this round's contenders get another chance. Never revive spectators.
    update public.room_players set energy = 1
      where room_id = r.id and kicked_at is null and not is_eliminated;
    get diagnostics survivors = row_count;
    update public.battle_matches set outcome = 'sudden_death', winner_player_id = null
      where room_id = r.id and round_number = r.battle_round;
  else
    update public.room_players set energy = 0, is_eliminated = true, eliminated_round = r.battle_round
      where room_id = r.id and kicked_at is null and not is_eliminated and energy <= 0;
    get diagnostics eliminated = row_count;
  end if;
  insert into public.room_events
    (id, room_id, created_at, kind, actor_nickname, gold_delta, round_number, message)
  values (gen_random_uuid(), r.id, now(), 'battle_round', '시스템', 0, r.battle_round,
    format('라운드 %s 종료! 생존자 %s명 (탈락 %s명)', r.battle_round, survivors, eliminated)
    || case when sudden then ' 서든데스! 에너지 1로 재대결!' else '' end);
  if survivors = 2 and eliminated > 0 then
    perform quiz_private.announce_battle_final(r.id, r.battle_round + 1);
  end if;

  update public.game_rooms set battle_phase = 'round_result' where id = r.id;
  if survivors = 1 then
    select id into champion from public.room_players
      where room_id = r.id and kicked_at is null and not is_eliminated and energy > 0;
    perform public.finish_battle_royale_room(r.id);
  end if;
  return jsonb_build_object('battle_round', r.battle_round,
    'battle_phase', case when survivors = 1 then 'finished' else 'round_result' end,
    'survivor_count', survivors, 'eliminated_count', eliminated, 'sudden_death', sudden,
    'has_champion', survivors = 1, 'champion_player_id', champion);
end;
$$;
-- Explicit projections keep private IDs, other students' names, and live
-- correctness counters out of all student-facing RPC responses.
create function quiz_private.battle_player(p public.room_players)
returns jsonb language sql stable strict security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id, 'nickname', public.mask_name_with_o(p.nickname), 'avatar_id', p.avatar_id,
    'energy', p.energy, 'score', p.score, 'is_eliminated', p.is_eliminated,
    'eliminated_round', p.eliminated_round, 'bye_count', p.bye_count,
    'battle_wins', p.battle_wins, 'battle_losses', p.battle_losses, 'final_rank', p.final_rank
  );
$$;

create function public.get_my_battle_state(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  r public.game_rooms;
  me public.room_players;
  m public.battle_matches;
  first_side boolean;
  opponent jsonb;
  my_match jsonb;
  question jsonb;
  featured jsonb := '[]';
  roster jsonb := '[]';
begin
  if not quiz_private.is_player(p_room_id) then raise exception 'not_a_player'; end if;
  select * into r from public.game_rooms where id = p_room_id;
  if r.game_mode <> 'battle_royale' then raise exception 'invalid_mode'; end if;
  select * into me from public.room_players where room_id = r.id and player_id = auth.uid();
  select * into m from public.battle_matches
    where room_id = r.id and round_number = r.battle_round and me.id in (player1_id, player2_id);
  if found then
    first_side := me.id = m.player1_id;
    select quiz_private.battle_player(p) into opponent from public.room_players p
      where p.id = case when first_side then m.player2_id else m.player1_id end;
    my_match := jsonb_build_object(
      'id', m.id, 'side', case when first_side then 'p1' else 'p2' end,
      'opponent', opponent, 'is_bye', m.is_bye, 'status', m.status,
      'submitted', (case when first_side then m.p1_submitted_at else m.p2_submitted_at end) is not null,
      'opponent_submitted', (case when first_side then m.p2_submitted_at else m.p1_submitted_at end) is not null,
      'elapsed_ms', case when first_side then m.p1_elapsed_ms else m.p2_elapsed_ms end,
      'is_correct', case when m.status = 'resolved'
        then case when first_side then m.p1_is_correct else m.p2_is_correct end end,
      'outcome', m.outcome, 'winner_player_id', m.winner_player_id
    );
  end if;
  if r.battle_phase = 'question' then
    select jsonb_build_object('id', q.id, 'prompt', q.prompt, 'choices', q.options,
      'time_limit_sec', q.time_limit_seconds)
    into question from public.questions q
    where q.quiz_set_id = r.quiz_set_id and q.position = r.current_question_index;
  end if;
  if me.is_eliminated then
    select coalesce(jsonb_agg(t.info), '[]'::jsonb) into featured
    from (
      select jsonb_build_object(
        'id', b.id, 'player1', quiz_private.battle_player(p1), 'player2', quiz_private.battle_player(p2),
        'is_bye', b.is_bye, 'status', b.status, 'outcome', b.outcome, 'winner_player_id', b.winner_player_id,
        'p1_submitted', b.p1_submitted_at is not null, 'p2_submitted', b.p2_submitted_at is not null
      ) as info
      from public.battle_matches b join public.room_players p1 on p1.id = b.player1_id
        left join public.room_players p2 on p2.id = b.player2_id
      where b.room_id = r.id and b.round_number = r.battle_round
      order by b.is_bye, p1.score + coalesce(p2.score, 0) desc, b.id limit 5
    ) t;
  end if;
  if r.battle_phase in ('lobby', 'finished') then
    select coalesce(jsonb_agg(quiz_private.battle_player(p) order by p.final_rank, p.joined_at, p.id),
      '[]'::jsonb) into roster
    from public.room_players p where p.room_id = r.id and p.kicked_at is null;
  end if;
  return jsonb_build_object(
    'room_id', r.id, 'status', r.status, 'battle_round', r.battle_round, 'battle_phase', r.battle_phase,
    'starting_energy', r.starting_energy, 'round_started_at', r.round_started_at, 'round_ends_at', r.round_ends_at,
    'server_time', now(), 'submitted_count', r.submitted_count,
    'me', quiz_private.battle_player(me) || jsonb_build_object(
      'nickname', me.nickname, 'xp_awarded', me.xp_awarded,
      'correct_count', case when r.battle_phase <> 'question' then me.correct_count end,
      'wrong_count', case when r.battle_phase <> 'question' then me.wrong_count end),
    'match', my_match, 'question', question, 'roster', roster,
    'is_spectator', me.is_eliminated, 'spectator_matches', featured,
    'survivor_count', (select count(*) from public.room_players
      where room_id = r.id and kicked_at is null and not is_eliminated and energy > 0)
  );
end;
$$;

revoke all on function quiz_private.lock_battle_room(uuid),
  quiz_private.announce_battle_final(uuid, int), quiz_private.battle_player(public.room_players),
  public.create_battle_royale_room(uuid, int), public.start_battle_royale_room(uuid),
  public.prepare_next_battle_round(uuid), public.begin_battle_question(uuid),
  public.get_my_battle_state(uuid), public.submit_battle_answer(uuid, uuid, int),
  public.resolve_battle_round(uuid), public.finish_battle_royale_room(uuid)
  from public, anon, authenticated;
grant execute on function public.create_battle_royale_room(uuid, int), public.start_battle_royale_room(uuid),
  public.prepare_next_battle_round(uuid), public.begin_battle_question(uuid),
  public.get_my_battle_state(uuid), public.submit_battle_answer(uuid, uuid, int),
  public.resolve_battle_round(uuid), public.finish_battle_royale_room(uuid)
  to authenticated;

commit;

-- Apply once after 008. Keep the authoritative match transitions and XP trigger intact.
begin;

-- Both views use the same public projection. Only the authenticated host may
-- request real names. No choice index or correctness flag belongs on the board.
create function quiz_private.battle_board(p_room uuid, p_round int, p_host boolean)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'is_bye', b.is_bye, 'status', b.status, 'outcome', b.outcome,
    'winner_player_id', b.winner_player_id,
    'player1', quiz_private.battle_player(a) || case when p_host then jsonb_build_object('nickname', a.nickname) else '{}'::jsonb end,
    'player2', case when z.id is not null then quiz_private.battle_player(z) ||
      case when p_host then jsonb_build_object('nickname', z.nickname) else '{}'::jsonb end end,
    'p1_submitted', b.p1_submitted_at is not null, 'p2_submitted', b.p2_submitted_at is not null,
    'p1_elapsed_ms', b.p1_elapsed_ms, 'p2_elapsed_ms', b.p2_elapsed_ms
  ) order by b.is_bye, b.id), '[]'::jsonb)
  from public.battle_matches b
    join public.room_players a on a.id = b.player1_id
    left join public.room_players z on z.id = b.player2_id
  where b.room_id = p_room and b.round_number = p_round;
$$;

-- Read room, roster and matches from one snapshot, even if a round is closing.
create function public.get_battle_arena(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  r public.game_rooms;
  question jsonb;
begin
  select * into r from public.game_rooms
    where id = p_room_id and host_id = auth.uid() and quiz_private.is_teacher();
  if not found then raise exception 'not_host'; end if;
  if r.game_mode <> 'battle_royale' then raise exception 'invalid_mode'; end if;
  if r.battle_phase = 'question' then
    select jsonb_build_object('id', q.id, 'prompt', q.prompt, 'choices', q.options,
      'time_limit_sec', q.time_limit_seconds) into question
      from public.questions q where q.quiz_set_id = r.quiz_set_id and q.position = r.current_question_index;
  end if;
  return jsonb_build_object(
    'room_id', r.id, 'server_time', now(), 'status', r.status, 'battle_phase', r.battle_phase,
    'battle_round', r.battle_round, 'starting_energy', r.starting_energy,
    'round_started_at', r.round_started_at, 'round_ends_at', r.round_ends_at,
    'submitted_count', r.submitted_count, 'question', question,
    'matches', quiz_private.battle_board(r.id, r.battle_round, true),
    'roster', coalesce((select jsonb_agg(quiz_private.battle_player(p) ||
      jsonb_build_object('nickname', p.nickname, 'player_id', p.player_id)
      order by p.final_rank, p.joined_at, p.id)
      from public.room_players p where p.room_id = r.id and p.kicked_at is null), '[]'::jsonb)
  );
end;
$$;

-- Preserve 008's approval, password and membership checks. A knocked-out
-- player's place is already fixed. Calculate it without writing final_rank,
-- since 005/008 use NULL to identify rows still awaiting XP settlement.
alter function public.get_my_battle_state(uuid) set schema quiz_private;
create function public.get_my_battle_state(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  snapshot jsonb := quiz_private.get_my_battle_state(p_room_id);
  place int;
  opponent_ms int;
begin
  if snapshot->>'is_spectator' = 'true' then
    if snapshot#>>'{me,final_rank}' is null then
      select standings.pos into place from (
        select p.player_id, row_number() over (order by p.eliminated_round desc nulls first,
          p.energy desc, p.correct_count desc, p.player_id) as pos
        from public.room_players p where p.room_id = p_room_id and p.kicked_at is null
      ) standings where player_id = auth.uid();
      snapshot := jsonb_set(snapshot, '{me,final_rank}', to_jsonb(place));
    end if;
    snapshot := jsonb_set(snapshot, '{spectator_matches}',
      quiz_private.battle_board(p_room_id, (snapshot->>'battle_round')::int, false));
  end if;
  if snapshot#>>'{match,id}' is not null then
    select case when snapshot#>>'{match,side}' = 'p1' then b.p2_elapsed_ms else b.p1_elapsed_ms end
      into opponent_ms from public.battle_matches b
      where b.room_id = p_room_id and b.id = (snapshot#>>'{match,id}')::uuid;
    snapshot := jsonb_set(snapshot, '{match,opponent_elapsed_ms}', coalesce(to_jsonb(opponent_ms),'null'::jsonb));
  end if;
  return snapshot || jsonb_build_object('total_players', (select count(*) from public.room_players p
    where p.room_id = p_room_id and p.kicked_at is null));
end;
$$;

-- Keep classic / gold reports on their original path. Count only real
-- submissions in the response-time average, including answered byes.
alter function public.get_room_report(uuid) rename to report_before_battle;
alter function public.report_before_battle(uuid) set schema quiz_private;
create function public.get_room_report(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  r public.game_rooms;
  players jsonb;
begin
  select * into r from public.game_rooms
    where id = p_room_id and host_id = auth.uid() and quiz_private.is_teacher();
  if not found then raise exception 'not_host'; end if;
  if r.game_mode <> 'battle_royale' then return quiz_private.report_before_battle(p_room_id); end if;
  if r.status <> 'finished' then raise exception 'room_not_finished'; end if;
  with timings as (
    select side.id, round(avg(side.elapsed))::int as avg_response_ms
    from public.battle_matches b
    cross join lateral (values (b.player1_id,b.p1_elapsed_ms),(b.player2_id,b.p2_elapsed_ms)) side(id,elapsed)
    where b.room_id = r.id and b.status = 'resolved' and side.elapsed is not null
    group by side.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'player_id', p.player_id, 'nickname', p.nickname, 'avatar_id', p.avatar_id,
    'final_rank', p.final_rank, 'eliminated_round', p.eliminated_round,
    'battle_wins', p.battle_wins, 'battle_losses', p.battle_losses,
    'correct_count', p.correct_count, 'wrong_count', p.wrong_count, 'avg_response_ms', t.avg_response_ms
  ) order by p.final_rank, p.id), '[]'::jsonb) into players
    from public.room_players p left join timings t on t.id = p.id
    where p.room_id = r.id and p.kicked_at is null;
  return jsonb_build_object('room_id', r.id, 'pin', r.pin, 'game_mode', r.game_mode,
    'title', (select title from public.quiz_sets where id = r.quiz_set_id),
    'round_count', r.battle_round, 'players', players);
end;
$$;

revoke all on function quiz_private.battle_board(uuid, int, boolean),
  quiz_private.get_my_battle_state(uuid), quiz_private.report_before_battle(uuid),
  public.get_my_battle_state(uuid), public.get_battle_arena(uuid), public.get_room_report(uuid)
  from public, anon, authenticated;
grant execute on function public.get_my_battle_state(uuid), public.get_battle_arena(uuid),
  public.get_room_report(uuid) to authenticated;

commit;

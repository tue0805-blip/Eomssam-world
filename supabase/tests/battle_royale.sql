-- Run as postgres after 008 or 009 in a test project. All fixtures roll back.
begin;
set local plpgsql.check_asserts = on;

create function pg_temp.battle_denied(reason text, statement text, a uuid, b uuid default null)
returns void language plpgsql as $$
begin
  execute statement using a, b;
  assert false, 'Expected failure: ' || statement;
exception when raise_exception then
  assert sqlerrm = reason, format('Expected %s, got %s from %s', reason, sqlerrm, statement);
end;
$$;

do $test$
declare
  teacher uuid := gen_random_uuid();
  other_teacher uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  students uuid[] := array(select gen_random_uuid() from generate_series(1,5));
  actor uuid;
  code text;
  quiz uuid;
  room uuid;
  room_pin text;
  rpc text;
  state jsonb;
  receipt jsonb;
  result jsonb;
  match_id uuid;
  old_match uuid;
  wrong_match uuid;
  bye_ids uuid[] := '{}';
  seen uuid[] := '{}';
  current_q uuid;
  spectator uuid;
  spectator_rank int;
  arena boolean := to_regprocedure('public.get_battle_arena(uuid)') is not null;
  winner uuid;
  runner_up uuid;
  old_xp int;
  correct int;
begin
  foreach rpc in array array[
    'create_battle_royale_room(uuid,int)', 'start_battle_royale_room(uuid)',
    'prepare_next_battle_round(uuid)', 'begin_battle_question(uuid)', 'get_my_battle_state(uuid)',
    'submit_battle_answer(uuid,uuid,int)', 'resolve_battle_round(uuid)', 'finish_battle_royale_room(uuid)'
  ] loop
    assert not has_function_privilege('anon', 'public.' || rpc, 'execute'), rpc;
    assert has_function_privilege('authenticated', 'public.' || rpc, 'execute'), rpc;
  end loop;
  assert not has_function_privilege('authenticated', 'quiz_private.lock_battle_room(uuid)', 'execute');
  if arena then
    assert not has_function_privilege('anon','public.get_battle_arena(uuid)','execute');
    assert not has_function_privilege('authenticated','quiz_private.battle_board(uuid,int,boolean)','execute');
    assert not has_function_privilege('authenticated','quiz_private.report_before_battle(uuid)','execute');
    assert not has_function_privilege('authenticated','quiz_private.get_my_battle_state(uuid)','execute');
  end if;
  assert not has_table_privilege('authenticated','public.battle_matches','insert,update,delete,truncate');
  assert not has_any_column_privilege('authenticated','public.battle_matches','update,insert');
  assert not has_any_column_privilege('anon','public.battle_matches','select');
  foreach code in array array['p1_selected_index','p2_selected_index','p1_is_correct','p2_is_correct'] loop
    assert not has_column_privilege('authenticated','public.battle_matches',code,'select');
  end loop;
  assert exists (select from pg_publication_tables where pubname = 'supabase_realtime'
    and schemaname = 'public' and tablename = 'battle_matches'
    and 'id' = any(attnames) and 'outcome' = any(attnames)
    and not (attnames && array['p1_selected_index','p2_selected_index','p1_is_correct','p2_is_correct']::name[]));
  assert public.mask_name_with_o('홍길동') = '홍O동';
  assert public.mask_name_with_o('김수') = '김O';

  insert into auth.users(id,email,raw_app_meta_data,is_anonymous) values
    (teacher,teacher::text || '@test.invalid','{"staff_account":true}',false),
    (other_teacher,other_teacher::text || '@test.invalid','{"staff_account":true}',false),
    (guest,null,'{}',true);
  update public.profiles set role='teacher', approval_status='approved' where id in (teacher,other_teacher);
  for i in 1..5 loop
    code := '995980' || i;
    insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
      (students[i],code || '@student.eomssam.local',jsonb_build_object('student_code',code,
        'display_name','학생' || i,'class_name','5학년 98반',
        'privacy_agreed',true,'privacy_consent_version','v1'),false);
  end loop;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  assert public.bulk_approve_students(students[1:4]) = 4;
  quiz := public.save_quiz(null,'대진 테스트','[
    {"prompt":"2개","options":["가","나"],"correct_index":0,"time_limit_seconds":10,"base_points":100},
    {"prompt":"3개","options":["가","나","다"],"correct_index":0,"time_limit_seconds":10,"base_points":100},
    {"prompt":"4개","options":["가","나","다","라"],"correct_index":0,"time_limit_seconds":10,"base_points":100}]');
  perform pg_temp.battle_denied('invalid_energy','select public.create_battle_royale_room($1,11)',quiz);
  room_pin := public.create_game_room(quiz);
  select id into room from public.game_rooms where pin = room_pin;
  perform pg_temp.battle_denied('invalid_mode','select public.start_battle_royale_room($1)',room);
  room_pin := public.create_gold_room(quiz,300,true);
  select id into room from public.game_rooms where pin = room_pin;
  perform pg_temp.battle_denied('invalid_mode','select public.finish_battle_royale_room($1)',room);

  -- Three players, four rounds: rotate byes, exhaust all questions, draw
  -- exactly at the same millisecond (all RPCs share the test transaction's now()).
  room_pin := public.create_battle_royale_room(quiz);
  select id into room from public.game_rooms where pin = room_pin and starting_energy = 5;
  assert room is not null;
  perform pg_temp.battle_denied('invalid_mode','select public.start_gold_quest($1)',room);
  perform set_config('request.jwt.claim.sub',students[5]::text,true);
  perform pg_temp.battle_denied('student_not_approved',
    format('select public.join_room(%L, '''')',room_pin), room);
  perform set_config('request.jwt.claim.sub',students[1]::text,true);
  perform public.update_my_avatar('robot');
  assert public.join_room(room_pin,'') = room;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform pg_temp.battle_denied('not_enough_players','select public.start_battle_royale_room($1)',room);
  foreach actor in array array[students[2],guest] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    assert public.join_room(room_pin,'손님왕') = room;
  end loop;
  state := public.get_my_battle_state(room);
  assert state @> '{"battle_phase":"lobby","me":{"avatar_id":"slime"},"match":null,"survivor_count":3}';
  assert jsonb_array_length(state->'roster') = 3 and state::text not like '%학생%';
  assert (select count(*) from public.room_players where room_id = room) = 1;
  foreach actor in array array[guest,other_teacher] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    perform pg_temp.battle_denied('not_host','select public.start_battle_royale_room($1)',room);
  end loop;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.start_battle_royale_room(room);
  perform pg_temp.battle_denied('invalid_transition','select public.start_battle_royale_room($1)',room);
  for turn in 1..4 loop
    if turn > 1 then perform public.prepare_next_battle_round(room); end if;
    assert (select count(*) from public.battle_matches where room_id = room and round_number = turn) = 2;
    assert (select count(distinct question_id) from public.battle_matches where room_id = room and round_number = turn) = 1;
    select player1_id,question_id into actor,current_q from public.battle_matches
      where room_id = room and round_number = turn and is_bye;
    assert actor is not null;
    if turn <= 3 then
      assert actor <> all(bye_ids) and current_q <> all(seen);
    else
      assert current_q <> seen[3] and actor <> bye_ids[3];
    end if;
    bye_ids := array_append(bye_ids,actor);
    seen := array_append(seen,current_q);
    perform pg_temp.battle_denied('invalid_transition','select public.prepare_next_battle_round($1)',room);
    perform set_config('request.jwt.claim.sub',students[1]::text,true);
    state := public.get_my_battle_state(room);
    assert state @> '{"battle_phase":"matchup","me":{"avatar_id":"robot"},"question":null,"round_ends_at":null}';
    assert state#>>'{me,id}' <> students[1]::text;
    perform set_config('request.jwt.claim.sub',teacher::text,true);
    perform public.begin_battle_question(room);
    perform pg_temp.battle_denied('invalid_transition','select public.begin_battle_question($1)',room);
    perform pg_temp.battle_denied('round_still_open','select public.resolve_battle_round($1)',room);
    foreach actor in array array[students[1],students[2],guest] loop
      perform set_config('request.jwt.claim.sub',actor::text,true);
      state := public.get_my_battle_state(room);
      assert (state#>>'{question,id}')::uuid = current_q;
      assert jsonb_array_length(state#>'{question,choices}') = left(state#>>'{question,prompt}',1)::int;
      assert state::text not like '%correct_index%' and state::text not like '%selected_index%';
      assert (state->>'round_ends_at')::timestamptz = now() + interval '10 seconds';
      assert not exists (select from public.questions where quiz_set_id = quiz);
      assert not exists (select from public.get_active_question(room));
      match_id := (state#>>'{match,id}')::uuid;
      if actor = students[1] then
        if old_match is not null then
          perform pg_temp.battle_denied('invalid_match','select public.submit_battle_answer($1,$2,0)',room,old_match);
        end if;
        old_match := match_id;
      end if;
      select id into wrong_match from public.battle_matches
        where room_id = room and round_number = turn and id <> match_id;
      assert wrong_match is not null;
      perform pg_temp.battle_denied('invalid_match','select public.submit_battle_answer($1,$2,0)',room,wrong_match);
      perform pg_temp.battle_denied('invalid_option','select public.submit_battle_answer($1,$2,4)',room,match_id);
      receipt := public.submit_battle_answer(room,match_id,0);
      assert receipt @> '{"submitted":true,"elapsed_ms":0}' and not (receipt ? 'is_correct');
      assert (receipt->>'all_submitted')::boolean = (actor = guest);
      if (state#>>'{match,is_bye}')::boolean then
        assert receipt @> '{"match_complete":true}' and state#>>'{match,opponent}' is null;
      else
        assert state#>>'{match,opponent,nickname}' like '_O_';
      end if;
      assert public.get_my_battle_state(room) @> '{"match":{"submitted":true,"is_correct":null},"me":{"correct_count":null}}';
      perform pg_temp.battle_denied('already_submitted','select public.submit_battle_answer($1,$2,0)',room,match_id);
    end loop;
    perform set_config('request.jwt.claim.sub',teacher::text,true);
    result := public.resolve_battle_round(room);
    assert result @> '{"survivor_count":3,"has_champion":false,"sudden_death":false,"battle_phase":"round_result"}';
    perform pg_temp.battle_denied('invalid_transition','select public.resolve_battle_round($1)',room);
    assert exists (select from public.battle_matches where room_id = room and round_number = turn and outcome = 'draw');
    assert exists (select from public.battle_matches where room_id = room and round_number = turn and outcome = 'bye');
    assert (select bool_and(energy = 5 and score = bye_count * 50 and correct_count = turn)
      from public.room_players where room_id = room);
  end loop;
  perform public.finish_battle_royale_room(room);
  assert (select count(distinct final_rank) from public.room_players where room_id = room) = 3;
  assert (select xp_awarded is null from public.room_players where room_id = room and player_id = guest);
-- Four active students. First draw, then two eliminations, a sudden
  -- death and a timed final. The kicked guest never appears in a pairing.
  room_pin := public.create_battle_royale_room(quiz,1);
  foreach actor in array array[students[1],students[2],students[3],students[4],guest] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    room := public.join_room(room_pin,'관전자');
  end loop;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.kick_player(room,guest);
  perform public.start_battle_royale_room(room);
  perform public.begin_battle_question(room);
  if arena then
    state := public.get_battle_arena(room);
    assert state @> '{"battle_phase":"question","starting_energy":1}';
    assert jsonb_array_length(state->'matches') = 2 and jsonb_array_length(state->'roster') = 4;
    assert state#>>'{matches,0,player1,nickname}' like '학생_';
    assert state::text not like '%correct_index%' and state::text not like '%selected_index%';
    perform pg_temp.battle_denied('room_not_finished','select public.get_room_report($1)',room);
  end if;
  foreach actor in array array[guest,students[5],other_teacher] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    if arena then
      perform pg_temp.battle_denied('not_host','select public.get_battle_arena($1)',room);
      perform pg_temp.battle_denied('not_host','select public.get_room_report($1)',room);
    end if;
    assert not exists (select id from public.battle_matches where room_id=room);
    perform pg_temp.battle_denied('not_a_player','select public.get_my_battle_state($1)',room);
    perform pg_temp.battle_denied('not_host','select public.begin_battle_question($1)',room);
    perform pg_temp.battle_denied('not_host','select public.prepare_next_battle_round($1)',room);
    perform pg_temp.battle_denied('not_host','select public.resolve_battle_round($1)',room);
    perform pg_temp.battle_denied('not_host','select public.finish_battle_royale_room($1)',room);
  end loop;
  perform set_config('request.jwt.claim.sub',students[1]::text,true);
  match_id := (public.get_my_battle_state(room)#>>'{match,id}')::uuid;
  reset role;
  update public.profiles set must_change_password=true where id=students[1];
  set local role authenticated;
  assert not exists (select id from public.battle_matches where room_id=room);
  perform pg_temp.battle_denied('not_a_player','select public.get_my_battle_state($1)',room);
  perform pg_temp.battle_denied('password_change_required','select public.submit_battle_answer($1,$2,0)',room,match_id);
  reset role;
  update public.profiles set must_change_password=false, approval_status='rejected' where id=students[1];
  set local role authenticated;
  perform pg_temp.battle_denied('student_not_approved','select public.submit_battle_answer($1,$2,0)',room,match_id);
  reset role;
  update public.profiles set approval_status='approved' where id=students[1];
  set local role authenticated;
  foreach actor in array students[1:4] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    state := public.get_my_battle_state(room);
    assert state @> '{"me":{"energy":1},"survivor_count":4}';
    perform public.submit_battle_answer(room,(state#>>'{match,id}')::uuid,0);
  end loop;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.resolve_battle_round(room);
  perform public.prepare_next_battle_round(room);
  assert not exists (
    select from public.battle_matches a join public.battle_matches b on a.room_id = b.room_id
    where a.room_id = room and a.round_number = 1 and b.round_number = 2
      and a.player1_id in (b.player1_id,b.player2_id) and a.player2_id in (b.player1_id,b.player2_id)
  );
  perform public.begin_battle_question(room);
  foreach actor in array students[1:4] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    state := public.get_my_battle_state(room);
    correct := case when state#>>'{match,side}' = 'p1' then 0 else 1 end;
    if correct = 1 then spectator := actor; end if;
    perform public.submit_battle_answer(room,(state#>>'{match,id}')::uuid,correct);
  end loop;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  result := public.resolve_battle_round(room);
  assert result @> '{"survivor_count":2,"eliminated_count":2,"has_champion":false}';
  assert (select bool_and(outcome='p1_win' and winner_player_id = player1_id)
    from public.battle_matches where room_id=room and round_number=2);
  assert (select count(*) from public.room_players where room_id=room and is_eliminated
    and eliminated_round=2 and energy=0 and battle_losses=1) = 2;
  assert (select count(*) from public.room_players where room_id=room and battle_wins=1 and score=100) = 2;
  perform public.prepare_next_battle_round(room);
  perform public.begin_battle_question(room);
  perform set_config('request.jwt.claim.sub',spectator::text,true);
  state := public.get_my_battle_state(room);
  assert state @> '{"is_spectator":true,"match":null,"me":{"energy":0,"eliminated_round":2}}';
  assert jsonb_array_length(state->'spectator_matches') = 1;
  if arena then
    spectator_rank := (state#>>'{me,final_rank}')::int;
    assert spectator_rank in (3,4) and state->>'total_players' = '4';
    assert (state->'spectator_matches')::text !~ '학생|selected_index|is_correct|correct_index';
    perform pg_temp.battle_denied('not_host','select public.get_battle_arena($1)',room);
    perform pg_temp.battle_denied('not_host','select public.get_room_report($1)',room);
  end if;
  assert state#>>'{spectator_matches,0,player1,nickname}' like '학O_';
  assert state#>>'{spectator_matches,0,player2,nickname}' like '학O_';
  assert not exists (select from public.room_events where room_id=room and message like '%학생%');
  assert exists (select from public.room_events where room_id=room and kind='battle_final' and message like '%학O%');
  match_id := (state#>>'{spectator_matches,0,id}')::uuid;
  perform pg_temp.battle_denied('player_eliminated','select public.submit_battle_answer($1,$2,0)',room,match_id);
  foreach actor in array students[1:4] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    if not (public.get_my_battle_state(room)->>'is_spectator')::boolean then
      perform public.submit_battle_answer(room,match_id,1);
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  result := public.resolve_battle_round(room);
  assert result @> '{"sudden_death":true,"survivor_count":2,"eliminated_count":0}';
  assert (select outcome='sudden_death' from public.battle_matches where id=match_id);
  assert (select count(*) from public.room_players where room_id=room and energy=1 and not is_eliminated
    and kicked_at is null) = 2;
  perform public.prepare_next_battle_round(room);
  perform public.begin_battle_question(room);
  select b.id,p1.player_id,p2.player_id into match_id,runner_up,winner
    from public.battle_matches b join public.room_players p1 on p1.id=b.player1_id
      join public.room_players p2 on p2.id=b.player2_id where b.room_id=room and b.round_number=4;
  perform set_config('request.jwt.claim.sub',winner::text,true);
  old_xp := (public.get_my_explorer_profile()->>'total_xp')::int;
  perform public.submit_battle_answer(room,match_id,0);
  reset role;
  -- Simulate 337 ms elapsing within the fixed test transaction clock.
  update public.game_rooms set round_started_at = now() - interval '337 milliseconds' where id=room;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',runner_up::text,true);
  receipt := public.submit_battle_answer(room,match_id,0);
  assert receipt @> '{"elapsed_ms":337,"match_complete":true}';
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  result := public.resolve_battle_round(room);
  assert result @> '{"has_champion":true,"battle_phase":"finished","survivor_count":1}';
  assert (select status='finished' and battle_phase='finished' and finished_at is not null
    from public.game_rooms where id=room);
  assert (select outcome='p2_win' and winner_player_id::text=result->>'champion_player_id'
    from public.battle_matches where id=match_id);
  assert (select final_rank=1 and xp_awarded=195 and score=200 and battle_wins=2
    from public.room_players where room_id=room and player_id=winner);
  assert (select final_rank=2 and eliminated_round=4 and xp_awarded=165
    from public.room_players where room_id=room and player_id=runner_up);
  assert (select count(distinct final_rank) from public.room_players where room_id=room) = 4;
  if arena then
    assert (select final_rank = spectator_rank from public.room_players where room_id=room and player_id=spectator);
    result := public.get_room_report(room);
    assert result @> '{"round_count":4,"game_mode":"battle_royale"}';
    assert jsonb_array_length(result->'players') = 4 and result#>>'{players,0,nickname}' like '학생_';
    assert result#>'{players,0}' @> '{"final_rank":1,"eliminated_round":null,"battle_wins":2}';
    assert result#>'{players,1}' @> '{"final_rank":2,"eliminated_round":4,"avg_response_ms":84}';
  end if;
  assert (select final_rank is null and xp_awarded is null from public.room_players
    where room_id=room and player_id=guest);
  assert (select count(*) from public.room_events where room_id=room and kind='battle_final') = 1;
  perform public.finish_battle_royale_room(room);
  perform pg_temp.battle_denied('invalid_transition','select public.resolve_battle_round($1)',room);
  perform set_config('request.jwt.claim.sub',winner::text,true);
  state := public.get_my_battle_state(room);
  assert state @> '{"me":{"final_rank":1,"xp_awarded":195,"correct_count":3,"wrong_count":1},"match":{"is_correct":true}}';
  if arena then assert state#>>'{match,opponent_elapsed_ms}' = '337'; end if;
  assert jsonb_array_length(state->'roster')=4 and state#>>'{roster,1,nickname}' like '학O_';
  assert (select count(*) from public.room_players where room_id=room) = 1;
  result := public.get_my_explorer_profile();
  assert (result->>'total_xp')::int = old_xp+195;
  assert result#>>'{recent_history,0,game_mode}' = 'battle_royale';
  assert result#>>'{recent_history,0,final_rank}' = '1';
-- A one-question quiz can repeat. Timeouts cost energy, but never
  -- fabricate submitted answers. The grace period is inclusive.
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  quiz := public.save_quiz(null,'단일 문항','[
    {"prompt":"한 문제","options":["A","B"],"correct_index":1,"time_limit_seconds":5,"base_points":100}]');
  room_pin := public.create_battle_royale_room(quiz,2);
  foreach actor in array array[students[3],guest] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    room := public.join_room(room_pin,'guest');
  end loop;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.start_battle_royale_room(room);
  assert exists (select from public.room_events where room_id=room and kind='battle_final');
  perform public.begin_battle_question(room);
  select id into match_id from public.battle_matches where room_id=room;
  reset role;
  update public.game_rooms set round_started_at=now()-interval '7 seconds',
    round_ends_at=now()-interval '2 seconds' where id=room;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',guest::text,true);
  perform pg_temp.battle_denied('time_expired','select public.submit_battle_answer($1,$2,1)',room,match_id);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  result := public.resolve_battle_round(room);
  assert result @> '{"has_champion":false,"survivor_count":2,"sudden_death":false}';
  assert (select outcome='both_wrong' from public.battle_matches where id=match_id);
  assert (select bool_and(energy=1 and wrong_count=0) from public.room_players where room_id=room);
  perform public.prepare_next_battle_round(room);
  perform public.begin_battle_question(room);
  select id into match_id from public.battle_matches where room_id=room and round_number=2;
  reset role;
  update public.game_rooms set round_started_at=now()-interval '6 seconds',
    round_ends_at=now()-interval '1 second' where id=room;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',students[3]::text,true);
  receipt := public.submit_battle_answer(room,match_id,1);
  assert receipt @> '{"elapsed_ms":6000,"match_complete":false}';
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform pg_temp.battle_denied('round_still_open','select public.finish_battle_royale_room($1)',room);
  reset role;
  update public.game_rooms set round_ends_at=now()-interval '1.01 seconds' where id=room;
  set local role authenticated;
  perform public.finish_battle_royale_room(room);
  assert (select final_rank=1 and score=100 and xp_awarded=165 from public.room_players
    where room_id=room and player_id=students[3]);
  assert (select final_rank=2 and energy=0 and xp_awarded is null from public.room_players
    where room_id=room and player_id=guest);

  -- Cancelling the opening matchup cannot be used to earn XP.
  room_pin := public.create_battle_royale_room(quiz);
  foreach actor in array students[1:3] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    room := public.join_room(room_pin,'');
  end loop;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.start_battle_royale_room(room);
  perform public.finish_battle_royale_room(room);
  assert not exists (select id from public.battle_matches where room_id=room);
  assert (select bool_and(xp_awarded is null and bye_count=0) from public.room_players where room_id=room);
end;
$test$;

select 'Battle Royale SQL checks passed' as result;
rollback;

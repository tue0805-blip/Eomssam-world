-- 001~004 적용 후 테스트 프로젝트의 SQL Editor에서 postgres로 실행합니다.
-- 사용자는 authenticated 권한으로 요청합니다. 모든 변경은 마지막에 롤백됩니다.
begin;
set local plpgsql.check_asserts = on;

create function pg_temp.expect_error(expected text, statement text, a uuid, b uuid default null, c uuid default null)
returns void language plpgsql security invoker as $$
begin
  execute statement using a, b, c;
  assert false, format('Expected %s from %s', expected, statement);
exception when raise_exception then
  assert sqlerrm = expected, format('Expected %s, got %s from %s', expected, sqlerrm, statement);
end $$;

do $test$
declare
  teacher uuid := gen_random_uuid();
  other_teacher uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  kicked uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  quiz uuid;
  q uuid;
  room uuid;
  classic uuid;
  room_pin text;
  actor uuid;
  attempt uuid;
  offer uuid;
  action jsonb;
  receipt jsonb;
  active jsonb;
  selected int;
  report jsonb;
  start_time timestamptz;
  first_prompts text[] := '{}';
  rewards constant jsonb := '[{"kind":"gold","amount":50},{"kind":"gold","amount":100},{"kind":"gold","amount":200}]';
  special constant jsonb := '[{"kind":"triple","amount":0},{"kind":"steal","amount":150},{"kind":"swap","amount":0}]';
  rpc text;
begin
  foreach rpc in array array[
    'create_gold_room(uuid,int,boolean)', 'start_gold_quest(uuid)', 'finish_gold_quest(uuid,boolean)',
    'get_next_gold_question(uuid)', 'submit_gold_answer(uuid,uuid,int)', 'open_gold_chest(uuid,uuid,int)',
    'resolve_chest_target(uuid,uuid,uuid)'
  ] loop
    assert not has_function_privilege('anon', 'public.' || rpc, 'execute'), rpc;
    assert has_function_privilege('authenticated', 'public.' || rpc, 'execute'), rpc;
  end loop;
  assert not has_table_privilege('authenticated', 'quiz_private.gold_turns', 'select,insert,update,delete,truncate');
  assert not has_function_privilege('authenticated', 'quiz_private.submit_answer(uuid,uuid,int)', 'execute');
  assert not has_function_privilege('authenticated', 'quiz_private.advance_room_state(uuid,text,int)', 'execute');
  assert not has_function_privilege('authenticated', 'quiz_private.pay_chest(quiz_private.gold_turns,uuid)', 'execute');
  assert not has_table_privilege('anon', 'public.room_events', 'select,insert,update,delete,truncate');
  assert not has_table_privilege('authenticated', 'public.room_events', 'insert,update,delete,truncate');
  assert not has_column_privilege('authenticated', 'public.room_players', 'gold', 'update');
  assert not has_column_privilege('authenticated', 'public.room_players', 'correct_count', 'update');
  assert not has_column_privilege('authenticated', 'public.game_rooms', 'ends_at', 'update');
  assert exists (select from pg_publication_tables where pubname = 'supabase_realtime'
    and schemaname = 'public' and tablename = 'room_events');

  insert into auth.users (id,email,raw_app_meta_data,is_anonymous)
    values (teacher,teacher::text || '@test.invalid','{"staff_account":true}',false),
           (other_teacher,other_teacher::text || '@test.invalid','{"staff_account":true}',false);
  insert into auth.users (id,email,raw_user_meta_data,is_anonymous)
    values (student,'9959999@student.eomssam.local',
      '{"student_code":"9959999","class_name":"5학년 99반","display_name":"학생",
        "role":"teacher","privacy_agreed":true,"privacy_consent_version":"v1"}',false);
  update public.profiles set approval_status = 'approved' where id in (student,teacher,other_teacher);
  insert into auth.users (id, raw_user_meta_data, is_anonymous)
    values (guest, '{}', true), (kicked, '{}', true), (outsider, '{}', true);
  update public.profiles set role = 'teacher' where id in (teacher, other_teacher);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  quiz := public.save_quiz(null, '보물 찾기', (
    select jsonb_agg(jsonb_build_object('prompt', '문제 ' || i, 'options', array['가','나','다','라'],
      'correct_index', 1, 'time_limit_seconds', 5, 'base_points', 1000) order by i)
    from generate_series(1, 3) i
  ));
  select id into strict q from public.questions where quiz_set_id = quiz and position = 0;
  perform pg_temp.expect_error('invalid_duration', 'select public.create_gold_room($1,59,true)', quiz);
  perform pg_temp.expect_error('invalid_duration', 'select public.create_gold_room($1,3601,true)', quiz);
  room_pin := public.create_game_room(quiz);
  select id into strict classic from public.game_rooms where pin = room_pin and game_mode = 'classic';
  perform pg_temp.expect_error('invalid_mode', 'select public.start_gold_quest($1)', classic);
  perform set_config('request.jwt.claim.sub', student::text, true);
  perform public.join_room(room_pin, '학생');
  perform pg_temp.expect_error('invalid_mode', 'select public.get_next_gold_question($1)', classic);
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(classic, 'finish', 0);

  room_pin := public.create_gold_room(quiz, 180, true);
  select id into strict room from public.game_rooms where pin = room_pin and game_mode = 'gold_quest'
    and status = 'waiting' and ends_at is null and duration_sec = 180 and allow_steal_swap;
  perform pg_temp.expect_error('invalid_mode', 'select public.advance_room_state($1,''start'',0)', room);
  perform set_config('request.jwt.claim.sub', other_teacher::text, true);
  perform pg_temp.expect_error('not_host', 'select public.start_gold_quest($1)', room);
  perform set_config('request.jwt.claim.sub', student::text, true);
  perform pg_temp.expect_error('teacher_required', 'select public.create_gold_room($1,180,true)', quiz);
  perform public.join_room(room_pin, '학생');
  perform set_config('request.jwt.claim.sub', guest::text, true);
  perform public.join_room(room_pin, '게스트');
  perform set_config('request.jwt.claim.sub', kicked::text, true);
  perform public.join_room(room_pin, '퇴장');
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.kick_player(room, kicked);
  start_time := clock_timestamp();
  perform public.start_gold_quest(room);
  assert (select status = 'playing' and ends_at between start_time + interval '180 seconds'
    and clock_timestamp() + interval '180 seconds' from public.game_rooms where id = room);
  perform pg_temp.expect_error('time_remaining', 'select public.finish_gold_quest($1)', room);
  perform pg_temp.expect_error('room_not_finished', 'select public.get_room_report($1)', room);
  perform set_config('request.jwt.claim.sub', kicked::text, true);
  perform pg_temp.expect_error('not_a_player', 'select public.get_next_gold_question($1)', room);
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  perform pg_temp.expect_error('room_closed', format('select public.join_room(%L,''지각'')', room_pin), room);
  perform pg_temp.expect_error('not_a_player', 'select public.get_next_gold_question($1)', room);

  -- 골드 리더보드는 퇴장자를 제외하고 보이며, 클래식 RPC로 채점하거나 정답을 조회할 수 없습니다.
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert (select count(*) = 2 from public.room_players where room_id = room);
  assert not exists (select from public.questions where quiz_set_id = quiz);
  assert not exists (select from public.get_active_question(room));
  assert not public.has_submitted(room);
  perform pg_temp.expect_error('invalid_mode', 'select public.submit_answer($1,$2,1)', room, q);
  perform pg_temp.expect_error('invalid_mode', 'select public.get_player_summary($1)', room);
  perform pg_temp.expect_error('not_host', 'select public.finish_gold_quest($1,true)', room);
  perform pg_temp.expect_error('time_remaining', 'select public.finish_gold_quest($1)', room);
  active := public.get_next_gold_question(room);
  assert active @> '{"state":"question","options":["가","나","다","라"]}';
  assert not jsonb_path_exists(active, '$.**.correct_index');
  assert public.get_next_gold_question(room) = active;
  first_prompts := array_append(first_prompts, active->>'prompt');
  attempt := (active->>'attempt_id')::uuid;
  perform set_config('request.jwt.claim.sub', guest::text, true);
  perform pg_temp.expect_error('stale_attempt', 'select public.submit_gold_answer($1,$2,1)', room, attempt);
  perform set_config('request.jwt.claim.sub', student::text, true);
  perform pg_temp.expect_error('invalid_option', 'select public.submit_gold_answer($1,$2,4)', room, attempt);
  assert public.submit_gold_answer(room, attempt, 0) @> '{"is_correct":false,"offer_id":null}';
  perform pg_temp.expect_error('stale_attempt', 'select public.submit_gold_answer($1,$2,1)', room, attempt);
  assert not exists (select from public.room_events where room_id = room);

  -- 게스트 200G → 학생 뺏기 150G → 교환 50G → 3배 150G → 추가 200G.
  -- 테스트 관리자만 미개봉 상자 내용을 고정합니다. 해당 상자 선택과 정산은 실제 학생 요청입니다.
  for i in 1..5 loop
    actor := case when i = 1 then guest else student end;
    selected := (array[2,1,2,0,2])[i];
    perform set_config('request.jwt.claim.sub', actor::text, true);
    active := public.get_next_gold_question(room);
    assert active->>'state' = 'question' and not (active ? 'correct_index');
    if i in (2,3) then
      assert not (active->>'prompt' = any(first_prompts));
      first_prompts := array_append(first_prompts, active->>'prompt');
    elsif i = 4 then
      assert active->>'prompt' <> first_prompts[3], 'Question repeated across shuffle boundary';
    end if;
    attempt := (active->>'attempt_id')::uuid;
    receipt := public.submit_gold_answer(room, attempt, 1);
    offer := (receipt->>'offer_id')::uuid;
    assert offer is not null and receipt @> '{"is_correct":true}';
    assert not (receipt ?| array['correct_index','chests']);
    perform pg_temp.expect_error('stale_attempt', 'select public.submit_gold_answer($1,$2,1)', room, attempt);
    active := public.get_next_gold_question(room);
    assert active @> jsonb_build_object('state','choose_chest','status','pending','offer_id',offer);
    assert not (active ?| array['chests','correct_index']);
    assert public.get_next_gold_question(room) = active;
    perform pg_temp.expect_error('invalid_option', 'select public.open_gold_chest($1,$2,-1)', room, offer);
    if i = 2 then
      perform set_config('request.jwt.claim.sub', guest::text, true);
      perform pg_temp.expect_error('stale_offer', 'select public.open_gold_chest($1,$2,1)', room, offer);
      perform set_config('request.jwt.claim.sub', student::text, true);
    end if;
    reset role;
    update quiz_private.gold_turns set chests = case when i in (1,5) then rewards else special end
      where room_id = room and player_id = actor and offer_id = offer and status = 'pending';
    assert found;
    set local role authenticated;
    action := public.open_gold_chest(room, offer, selected);
    assert (action->>'selected_index')::int = selected;
    assert action->'chests' = (case when i in (1,5) then rewards else special end);
    if i in (2,3) then
      assert action @> '{"status":"awaiting_target","gold_delta":0}';
      assert public.open_gold_chest(room, offer, selected) = action;
      perform pg_temp.expect_error('stale_offer', 'select public.open_gold_chest($1,$2,0)', room, offer);
      active := public.get_next_gold_question(room);
      assert active @> jsonb_build_object('state','pick_target','status','awaiting_target',
        'selected_index',selected,'chests',special,'offer_id',offer);
      assert public.get_next_gold_question(room) = active;
      assert (select count(*) = i - 1 from public.room_events where room_id = room);
      perform set_config('request.jwt.claim.sub', guest::text, true);
      perform pg_temp.expect_error('stale_offer', 'select public.resolve_chest_target($1,$2,$3)', room, offer, student);
      perform set_config('request.jwt.claim.sub', student::text, true);
      perform pg_temp.expect_error('invalid_target', 'select public.resolve_chest_target($1,$2,$3)', room, offer, student);
      perform pg_temp.expect_error('invalid_target', 'select public.resolve_chest_target($1,$2,$3)', room, offer, kicked);
      action := public.resolve_chest_target(room, offer, guest);
      perform pg_temp.expect_error('stale_offer', 'select public.resolve_chest_target($1,$2,$3)', room, offer, guest);
      assert (select sum(gold) = 200 from public.room_players where room_id = room);
    else
      assert action->>'status' = 'resolved';
    end if;
    assert (action->>'gold_delta')::int = (array[200,150,-100,100,200])[i];
    perform pg_temp.expect_error('stale_offer', 'select public.open_gold_chest($1,$2,0)', room, offer);
    assert (select count(*) = i from public.room_events where room_id = room);
  end loop;

  perform set_config('request.jwt.claim.sub', guest::text, true);
  assert (select count(*) = 2 from public.room_events where room_id = room
    and actor_player_id = student and target_player_id = guest and actor_nickname = '학생'
    and target_nickname = '게스트' and ((kind = 'steal' and gold_delta = 150) or (kind = 'swap' and gold_delta = -100)));
  perform pg_temp.expect_error('not_host', 'select public.get_room_report($1)', room);
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  assert not exists (select from public.room_events where room_id = room);
  assert not exists (select from public.room_players where room_id = room);
  perform set_config('request.jwt.claim.sub', kicked::text, true);
  assert not exists (select from public.room_events where room_id = room);
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  assert (select count(*) = 5 from public.room_events where room_id = room);
  perform public.finish_gold_quest(room, true);
  perform public.finish_gold_quest(room);
  report := public.get_room_report(room);
  assert report @> jsonb_build_object('game_mode','gold_quest','room_id',room,'pin',room_pin,'title','보물 찾기');
  assert jsonb_array_length(report->'players') = 2;
  assert report #> '{players,0}' @> '{"nickname":"학생","gold":350,"correct_count":4,"wrong_count":1}';
  assert report #> '{players,1}' @> '{"nickname":"게스트","gold":150,"correct_count":1,"wrong_count":0}';
  perform set_config('request.jwt.claim.sub', other_teacher::text, true);
  perform pg_temp.expect_error('not_host', 'select public.get_room_report($1)', room);

  -- 한 명뿐이거나 교사가 뺏기·바꾸기를 끄면 미선택 상자에도 대상형 보상이 없습니다.
  for solo in 0..1 loop
    perform set_config('request.jwt.claim.sub', teacher::text, true);
    room_pin := public.create_gold_room(quiz, 60, solo = 1);
    perform set_config('request.jwt.claim.sub', student::text, true);
    room := public.join_room(room_pin, '학생');
    if solo = 0 then
      perform set_config('request.jwt.claim.sub', guest::text, true);
      perform public.join_room(room_pin, '게스트');
    end if;
    perform set_config('request.jwt.claim.sub', teacher::text, true);
    perform public.start_gold_quest(room);
    perform set_config('request.jwt.claim.sub', student::text, true);
    for i in 1..10 loop
      active := public.get_next_gold_question(room);
      receipt := public.submit_gold_answer(room, (active->>'attempt_id')::uuid, 1);
      action := public.open_gold_chest(room, (receipt->>'offer_id')::uuid, 0);
      assert action->>'status' = 'resolved' and jsonb_array_length(action->'chests') = 3;
      assert action->'chests' @> '[{"kind":"gold"}]';
      assert not exists (select from jsonb_array_elements(action->'chests') reward
        where reward->>'kind' not in ('gold','triple'));
    end loop;
    perform set_config('request.jwt.claim.sub', teacher::text, true);
    perform public.finish_gold_quest(room, true);
  end loop;

  -- 진행 중 세 사용자의 상태를 각각 문제 풀이, 상자 선택, 대상 선택으로 고정합니다.
  room_pin := public.create_gold_room(quiz, 60, true);
  perform set_config('request.jwt.claim.sub', student::text, true);
  room := public.join_room(room_pin, '학생');
  perform set_config('request.jwt.claim.sub', guest::text, true);
  perform public.join_room(room_pin, '게스트');
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  perform public.join_room(room_pin, '대기');
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.start_gold_quest(room);
  perform set_config('request.jwt.claim.sub', student::text, true);
  active := public.get_next_gold_question(room);
  attempt := (active->>'attempt_id')::uuid;
  perform set_config('request.jwt.claim.sub', guest::text, true);
  active := public.get_next_gold_question(room);
  receipt := public.submit_gold_answer(room, (active->>'attempt_id')::uuid, 1);
  offer := (receipt->>'offer_id')::uuid;
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  active := public.get_next_gold_question(room);
  receipt := public.submit_gold_answer(room, (active->>'attempt_id')::uuid, 1);
  reset role;
  update quiz_private.gold_turns set chests = special where room_id = room and player_id = outsider;
  set local role authenticated;
  -- With all balances at 0, 016 converts a steal to +50G. A swap still
  -- requires a target, which is the state needed for the deadline check.
  action := public.open_gold_chest(room, (receipt->>'offer_id')::uuid, 2);
  assert action->>'status' = 'awaiting_target';

  -- 시간 만료를 재현합니다. 늦은 쓰기는 모두 거절하고 재접속으로 종료를 확정합니다.
  reset role;
  assert not exists (select from quiz_private.room_rounds where room_id = room);
  update public.game_rooms set ends_at = clock_timestamp() - interval '1 second' where id = room;
  set local role authenticated;
  perform pg_temp.expect_error('time_expired', 'select public.resolve_chest_target($1,$2,$3)',
    room, (receipt->>'offer_id')::uuid, student);
  perform set_config('request.jwt.claim.sub', guest::text, true);
  perform pg_temp.expect_error('time_expired', 'select public.open_gold_chest($1,$2,0)', room, offer);
  perform set_config('request.jwt.claim.sub', student::text, true);
  perform pg_temp.expect_error('time_expired', 'select public.submit_gold_answer($1,$2,1)', room, attempt);
  assert public.get_next_gold_question(room) @> '{"state":"finished"}';
  perform public.finish_gold_quest(room);
  assert (select status = 'finished' from public.game_rooms where id = room);
  assert not exists (select from public.room_events where room_id = room);
  assert (select sum(gold) = 0 and sum(correct_count) = 2 and sum(wrong_count) = 0
    from public.room_players where room_id = room);
  perform pg_temp.expect_error('room_not_playing', 'select public.submit_gold_answer($1,$2,1)', room, attempt);

  -- 참가자 0명인 방에서도 교사 타이머로 종료할 수 있어야 합니다.
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  room_pin := public.create_gold_room(quiz, 60, true);
  select id into strict room from public.game_rooms where pin = room_pin;
  perform public.start_gold_quest(room);
  reset role;
  update public.game_rooms set ends_at = clock_timestamp() - interval '1 second' where id = room;
  set local role authenticated;
  perform public.finish_gold_quest(room);
  assert public.get_room_report(room)->'players' = '[]'::jsonb;
end
$test$;

select 'Gold Quest SQL checks passed' as result;
rollback;

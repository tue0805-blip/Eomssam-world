-- 001, 002 적용 후 테스트 프로젝트 SQL Editor에서 postgres로 전체 실행합니다.
-- JWT의 sub와 DB 역할을 바꿔 검사하며 테스트 계정 등 모든 변경은 롤백합니다.
begin;
set local plpgsql.check_asserts = on;

-- 호출자의 권한으로 실행합니다. 성공하거나 예상과 다른 오류가 나면 테스트가 실패합니다.
create function pg_temp.expect_error(expected text, statement text, a uuid default null, b uuid default null)
returns void language plpgsql security invoker as $$
begin
  execute statement using a, b;
  assert false, format('Expected %s from %s', expected, statement);
exception when others then
  assert sqlstate = expected or (sqlstate = 'P0001' and sqlerrm = expected),
    format('Expected %s, got %s (%s) from %s', expected, sqlerrm, sqlstate, statement);
end $$;

do $test$
declare
  teacher uuid := gen_random_uuid();
  other_teacher uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  removed uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  quiz uuid;
  revision uuid;
  questions_json jsonb;
  room uuid;
  room_pin text;
  q uuid[];
  active record;
  result record;
begin
  -- 익명 키와 로그인 사용자의 직접 조작 권한을 검사합니다.
  assert (select count(*) = 2 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public'
          and tablename in ('game_rooms', 'room_players')), 'Realtime publication';
  assert not has_function_privilege('anon', 'public.submit_answer(uuid,uuid,int)', 'execute');
  assert not has_function_privilege('anon', 'public.has_submitted(uuid)', 'execute');
  assert not has_function_privilege('anon', 'public.save_quiz(uuid,text,jsonb)', 'execute');
  assert not has_column_privilege('authenticated', 'public.room_players', 'score', 'update');
  assert not has_column_privilege('authenticated', 'public.game_rooms', 'question_started_at', 'update');
  assert not has_column_privilege('authenticated', 'public.game_rooms', 'status', 'update');
  assert not has_column_privilege('authenticated', 'public.game_rooms', 'current_question_index', 'update');
  assert not has_column_privilege('authenticated', 'public.submissions', 'points', 'insert');
  assert not has_column_privilege('authenticated', 'public.profiles', 'role', 'update');
  assert not has_column_privilege('authenticated', 'public.questions', 'correct_index', 'update');

  insert into auth.users (id,email,raw_app_meta_data,is_anonymous)
    values (teacher,teacher::text || '@test.invalid','{"staff_account":true}',false),
           (other_teacher,other_teacher::text || '@test.invalid','{"staff_account":true}',false);
  insert into auth.users (id,email,raw_user_meta_data,is_anonymous)
    values (student,'9959999@student.eomssam.local',
      '{"student_code":"9959999","class_name":"5학년 99반","display_name":"학생",
        "role":"teacher","privacy_agreed":true,"privacy_consent_version":"v1"}',false);
  update public.profiles set approval_status = 'approved' where id in (student,teacher,other_teacher);
  insert into auth.users (id, raw_user_meta_data, is_anonymous)
    values (guest, '{}', true),
           (removed, '{}', true), (outsider, '{}', true);
  assert (select role = 'student' from public.profiles where id = student), 'Metadata granted teacher access';
  update public.profiles set role = 'teacher' where id in (teacher, other_teacher);

  -- 출제, 수정, 잘못된 편집의 원자적 거부
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  select jsonb_agg(jsonb_build_object(
    'prompt', '문항 ' || i, 'options', array['가','나'], 'correct_index', i % 2,
    'time_limit_seconds', 30, 'base_points', 400 + i * 100
  ) order by i) into questions_json from generate_series(0, 3) i;
  quiz := public.save_quiz(null, '초안', questions_json);
  assert public.save_quiz(quiz, '테스트', questions_json) = quiz;
  perform pg_temp.expect_error('invalid_quiz', 'select public.save_quiz($1, ''빈 세트'', ''[]'')', quiz);
  perform pg_temp.expect_error('invalid_question',
    format('select public.save_quiz($1, ''잘못된 수정'', %L::jsonb)',
           jsonb_set(questions_json, '{3,correct_index}', '2')), quiz);
  assert (select title = '테스트' from public.quiz_sets where id = quiz);
  select array_agg(id order by position) into q from public.questions where quiz_set_id = quiz;
  assert array_length(q, 1) = 4;
  room_pin := public.create_game_room(quiz);
  assert room_pin ~ '^[0-9]{6}$';
  select id into strict room from public.game_rooms where pin = room_pin and host_id = teacher;
  perform pg_temp.expect_error('quiz_in_use', 'select public.delete_quiz($1)', quiz);
  perform pg_temp.expect_error('quiz_in_use',
    format('select public.save_quiz($1, ''수정'', %L::jsonb)', questions_json), quiz);

  -- 교사 간 자료 격리 및 학생의 직접 조회·관리 차단
  perform set_config('request.jwt.claim.sub', other_teacher::text, true);
  assert not exists (select from public.quiz_sets where id = quiz);
  assert not exists (select from public.questions where quiz_set_id = quiz);
  perform pg_temp.expect_error('quiz_not_found', 'select public.create_game_room($1)', quiz);
  perform pg_temp.expect_error('quiz_not_found', 'select public.delete_quiz($1)', quiz);
  perform pg_temp.expect_error('quiz_not_found',
    format('select public.save_quiz($1, ''수정'', %L::jsonb)', questions_json), quiz);
  perform pg_temp.expect_error('not_host', 'select public.advance_room_state($1, ''start'', 0)', room);
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert not exists (select from public.game_rooms where id = room);
  perform pg_temp.expect_error('teacher_required', 'select public.create_game_room($1)', quiz);
  perform pg_temp.expect_error('teacher_required',
    format('select public.save_quiz(null, ''학생'', %L::jsonb)', questions_json));
  assert public.join_room(room_pin, '학생') = room;
  assert public.join_room(room_pin, '학생') = room;
  assert not exists (select from public.get_active_question(room));
  assert not exists (select correct_index from public.questions where quiz_set_id = quiz);
  perform pg_temp.expect_error('42501', 'update public.game_rooms set status = ''playing'' where id = $1', room);
  perform pg_temp.expect_error('not_host', 'select public.advance_room_state($1, ''start'', 0)', room);

  -- 강퇴 후 재입장과 다른 학생의 강퇴 기록 조회를 차단합니다.
  perform set_config('request.jwt.claim.sub', removed::text, true);
  assert public.join_room(room_pin, '퇴장 대상') = room;
  perform set_config('request.jwt.claim.sub', guest::text, true);
  assert public.join_room(room_pin, '게스트') = room;
  perform pg_temp.expect_error('not_host', 'select public.kick_player($1, $2)', room, student);
  perform set_config('request.jwt.claim.sub', other_teacher::text, true);
  perform pg_temp.expect_error('not_host', 'select public.kick_player($1, $2)', room, removed);
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.kick_player(room, removed);
  assert (select kicked_at is not null from public.room_players where room_id = room and player_id = removed);
  perform set_config('request.jwt.claim.sub', removed::text, true);
  assert not exists (select from public.game_rooms where id = room);
  assert (select kicked_at is not null from public.room_players where room_id = room and player_id = removed);
  perform pg_temp.expect_error('player_kicked', format('select public.join_room(%L, ''재입장'')', room_pin));
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert (select count(*) = 2 from public.room_players where room_id = room);

  -- 대기 → 출제. 진행 중에는 기존 참가자의 재접속만 허용합니다.
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'start', 0);
  perform pg_temp.expect_error('invalid_transition', 'select public.advance_room_state($1, ''next'', 0)', room);
  perform pg_temp.expect_error('invalid_transition', 'select public.kick_player($1, $2)', room, student);
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  perform pg_temp.expect_error('room_closed', format('select public.join_room(%L, ''지각'')', room_pin));
  assert not exists (select from public.get_active_question(room));
  assert not public.has_submitted(room);
  perform pg_temp.expect_error('not_a_player', 'select public.submit_answer($1, $2, 0)', room, q[1]);
  perform set_config('request.jwt.claim.sub', removed::text, true);
  assert not exists (select from public.get_active_question(room));
  assert (select count(*) = 1 and bool_and(player_id = removed and kicked_at is not null)
          from public.room_players where room_id = room);
  perform pg_temp.expect_error('not_a_player', 'select public.submit_answer($1, $2, 0)', room, q[1]);
  perform set_config('request.jwt.claim.sub', guest::text, true);
  assert public.join_room(room_pin, '게스트') = room;
  perform public.submit_answer(room, q[1], 0);
  assert public.has_submitted(room);

  -- 출제 중 현재 문항과 제출 수만 노출합니다.
  perform set_config('request.jwt.claim.sub', student::text, true);
  select * into strict active from public.get_active_question(room);
  assert active.id = q[1] and active.options = array['가','나'];
  assert active.server_time = now() and active.question_started_at = now();
  assert not (to_jsonb(active) ? 'correct_index'), 'RPC disclosed answer';
  assert not public.has_submitted(room);
  assert not exists (select from public.room_players where room_id = room);
  assert not exists (select from public.submissions where room_id = room);
  assert (select submitted_count = 1 from public.game_rooms where id = room);
  perform pg_temp.expect_error('question_not_active', 'select public.submit_answer($1, $2, 1)', room, q[2]);
  perform pg_temp.expect_error('invalid_option', 'select public.submit_answer($1, $2, 2)', room, q[1]);

  -- 제출 성공 시 한 행이 반환되지만, 정답·점수·연속 정답은 공개 전까지 보이지 않습니다.
  select * into strict result from public.submit_answer(room, q[1], 0);
  assert result is null, 'Scoring data returned before reveal';
  assert public.has_submitted(room);
  perform pg_temp.expect_error('23505', 'select public.submit_answer($1, $2, 1)', room, q[1]);
  assert (select submitted_count = 2 from public.game_rooms where id = room);
  assert not exists (select from public.submissions where room_id = room);
  assert not exists (select from public.room_players where room_id = room);

  -- 마감 후에는 제출할 수 없고, 진행 교사만 원본 정답을 봅니다.
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  assert (select count(*) = 2 from public.submissions where room_id = room);
  assert (select count(*) = 2 from public.room_players where room_id = room and kicked_at is null);
  perform public.advance_room_state(room, 'reveal', 0);
  assert (select correct_index = 0 from public.questions where id = q[1]);
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert not exists (select from public.get_active_question(room));
  assert not public.has_submitted(room);
  assert not exists (select correct_index from public.questions where id = q[1]);
  -- now()가 고정되어 첫 정답은 기본 400점과 속도 점수 500점을 받습니다.
  assert (select count(*) = 2 from public.room_players where room_id = room);
  assert (select count(*) = 1 and bool_and(player_id = student and is_correct and points = 900)
          from public.submissions where room_id = room);
  assert (select score = 900 and streak = 1 from public.room_players where room_id = room and player_id = student);
  perform pg_temp.expect_error('room_not_playing', 'select public.submit_answer($1, $2, 0)', room, q[1]);
  perform set_config('request.jwt.claim.sub', removed::text, true);
  assert not exists (select correct_index from public.questions where id = q[1]);
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  assert not exists (select correct_index from public.questions where id = q[1]);

  -- 다음 문항에서는 제출 수가 초기화되고 오래된 요청은 거부됩니다.
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'next', 0);
  assert (select submitted_count = 0 from public.game_rooms where id = room);
  perform pg_temp.expect_error('stale_room', 'select public.advance_room_state($1, ''reveal'', 0)', room);
  reset role;
  update public.game_rooms set question_started_at = now() - interval '15 seconds' where id = room;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert not public.has_submitted(room);
  assert not exists (select from public.submissions where room_id = room);
  perform pg_temp.expect_error('question_not_active', 'select public.submit_answer($1, $2, 0)', room, q[1]);
  select * into strict result from public.submit_answer(room, q[2], 1);
  assert result is null and public.has_submitted(room);

  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'reveal', 1);
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert (select points = 850 from public.submissions where room_id = room and question_id = q[2]);
  assert (select score = 1750 and streak = 2 from public.room_players where room_id = room and player_id = student);
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'next', 1);
  perform set_config('request.jwt.claim.sub', student::text, true);
  select * into strict result from public.submit_answer(room, q[3], 1);
  assert result is null and public.has_submitted(room);
  perform set_config('request.jwt.claim.sub', guest::text, true);
  select * into strict result from public.submit_answer(room, q[3], 0);
  assert result is null and public.has_submitted(room);

  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'reveal', 2);
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert (select not is_correct and points = 0 from public.submissions where room_id = room and question_id = q[3]);
  assert (select sum(points) = 1750 from public.submissions where room_id = room);
  assert (select score = 1750 and streak = 0 from public.room_players where room_id = room and player_id = student);
  perform set_config('request.jwt.claim.sub', guest::text, true);
  assert (select points = 1100 from public.submissions where room_id = room and question_id = q[3]);
  assert (select streak = 1 from public.room_players where room_id = room and player_id = guest);
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'next', 2);
  reset role;
  update public.game_rooms set question_started_at = now() - interval '31 seconds' where id = room;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert not exists (select from public.get_active_question(room));
  perform pg_temp.expect_error('time_expired', 'select public.submit_answer($1, $2, 1)', room, q[4]);
  assert not public.has_submitted(room);
  assert (select submitted_count = 0 from public.game_rooms where id = room);

  -- 종료된 방의 점수와 원래 문항은 퀴즈 편집·삭제 후에도 보존됩니다.
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'reveal', 3);
  perform public.advance_room_state(room, 'finish', 3);
  assert (select status = 'finished' from public.game_rooms where id = room);
  revision := public.save_quiz(quiz, '새 버전', questions_json);
  assert revision <> quiz;
  assert (select archived from public.quiz_sets where id = quiz);
  assert (select count(*) = 4 from public.questions where quiz_set_id = quiz);
  assert (select count(*) = 5 from public.submissions where room_id = room);
  perform public.delete_quiz(revision);
  assert (select archived from public.quiz_sets where id = revision);
  perform pg_temp.expect_error('quiz_not_found', 'select public.create_game_room($1)', revision);
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert not exists (select from public.get_active_question(room));
  assert not exists (select correct_index from public.questions where quiz_set_id = quiz);
  assert (select score = 1750 from public.room_players where room_id = room and player_id = student);
end
$test$;

select 'Quiz SQL checks passed' as result;
rollback;

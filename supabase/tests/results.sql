-- 001~003 적용 후 테스트 프로젝트의 SQL Editor에서 postgres로 실행합니다.
-- 학생 및 교사 요청은 실제 authenticated 권한으로 검사하며, 전체 변경은 롤백합니다.
begin;
set local plpgsql.check_asserts = on;

create function pg_temp.expect_denied(rpc text, room uuid, expected text)
returns void language plpgsql security invoker as $$
begin
  execute format('select public.%I($1)', rpc) using room;
  assert false, format('Expected %s from %s', expected, rpc);
exception when raise_exception then
  assert sqlerrm = expected, format('Expected %s, got %s from %s', expected, sqlerrm, rpc);
end $$;

do $test$
declare
  teacher uuid := gen_random_uuid();
  other_teacher uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  silent uuid := gen_random_uuid();
  kicked uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  quiz uuid;
  q uuid[];
  room_pin text;
  room uuid;
  cancelled uuid;
  unanswered uuid;
  active record;
  receipt record;
  summary jsonb;
  report jsonb;
begin
  -- 기존 정답 키 RPC와 내부 시각 기록은 학생에게 공개하지 않습니다.
  assert not has_function_privilege('anon', 'public.get_player_summary(uuid)', 'execute');
  assert not has_function_privilege('anon', 'public.get_room_report(uuid)', 'execute');
  assert to_regprocedure('public.get_revealed_answer(uuid)') is null;
  assert not has_table_privilege('authenticated', 'quiz_private.room_rounds', 'select,insert,update,delete,truncate');
  assert not has_table_privilege('anon', 'quiz_private.room_rounds', 'select,insert,update,delete,truncate');

  insert into auth.users (id,email,raw_app_meta_data,is_anonymous)
    values (teacher,teacher::text || '@test.invalid','{"staff_account":true}',false),
           (other_teacher,other_teacher::text || '@test.invalid','{"staff_account":true}',false);
  insert into auth.users (id,email,raw_user_meta_data,is_anonymous)
    values (student,'9959999@student.eomssam.local',
      '{"student_code":"9959999","class_name":"5학년 99반","display_name":"학생",
        "role":"teacher","privacy_agreed":true,"privacy_consent_version":"v1"}',false);
  update public.profiles set approval_status = 'approved' where id in (student,teacher,other_teacher);
  insert into auth.users (id, raw_user_meta_data, is_anonymous)
    values (guest, '{}', true), (silent, '{}', true), (kicked, '{}', true), (outsider, '{}', true);
  update public.profiles set role = 'teacher' where id in (teacher, other_teacher);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  quiz := public.save_quiz(null, '한글 퀴즈', (
    select jsonb_agg(jsonb_build_object(
      'prompt', '문제 ' || i, 'options', array['가','나','다','라'],
      'correct_index', 1, 'time_limit_seconds', 20, 'base_points', 1000
    ) order by i) from generate_series(1, 4) i
  ));
  select array_agg(id order by position) into q from public.questions where quiz_set_id = quiz;
  room_pin := public.create_game_room(quiz);
  select id into strict room from public.game_rooms where pin = room_pin;
  perform pg_temp.expect_denied('get_player_summary', room, 'not_a_player');
  perform pg_temp.expect_denied('get_room_report', room, 'room_not_finished');

  perform set_config('request.jwt.claim.sub', student::text, true);
  perform public.join_room(room_pin, '학생');
  perform set_config('request.jwt.claim.sub', guest::text, true);
  perform public.join_room(room_pin, '게스트');
  perform set_config('request.jwt.claim.sub', silent::text, true);
  perform public.join_room(room_pin, '미응답');
  perform set_config('request.jwt.claim.sub', kicked::text, true);
  perform public.join_room(room_pin, '퇴장');
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.kick_player(room, kicked);
  perform set_config('request.jwt.claim.sub', kicked::text, true);
  perform pg_temp.expect_denied('get_player_summary', room, 'not_a_player');
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  perform pg_temp.expect_denied('get_player_summary', room, 'not_a_player');
  perform set_config('request.jwt.claim.sub', student::text, true);
  summary := public.get_player_summary(room);
  assert summary @> '{"status":"waiting","nickname":"학생","player_count":3,"question_count":0,"rank":null,"marks":null}';
  assert not jsonb_path_exists(summary, '$.**.correct_index');

  -- 이 트랜잭션의 now()는 일정합니다. 테스트 관리자가 시작 시각만 바꿔 응답 시간을 재현합니다.
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'start', 0);
  reset role;
  assert (select started_at = now() from quiz_private.room_rounds where room_id = room and question_id = q[1]);
  update public.game_rooms set question_started_at = now() - interval '5 seconds' where id = room;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', student::text, true);
  select * into strict active from public.get_active_question(room);
  assert active.id = q[1] and active.options = array['가','나','다','라'];
  assert not (to_jsonb(active) ? 'correct_index');
  assert not exists (select correct_index from public.questions where quiz_set_id = quiz);
  assert public.get_player_summary(room) @> '{"status":"playing","submitted":false,"question_count":1,"marks":null}';
  select * into strict receipt from public.submit_answer(room, q[1], 1);
  assert receipt is null and not (to_jsonb(receipt) ? 'correct_index');

  -- 새로고침 직후에도 제출 여부만 복구합니다. 채점 결과가 드러나는 필드는 공개 전까지 null입니다.
  assert public.join_room(room_pin, '다른 이름') = room;
  summary := public.get_player_summary(room);
  assert summary @> '{"status":"playing","current_question_index":0,"nickname":"학생","submitted":true,
    "score":null,"streak":null,"rank":null,"correct_count":null,"is_correct":null,
    "selected_text":null,"prompt":null,"points":null,"marks":null}';
  assert not jsonb_path_exists(summary, '$.**.correct_index');
  assert not exists (select from public.room_players where room_id = room);
  assert not exists (select from public.submissions where room_id = room);
  perform pg_temp.expect_denied('get_room_report', room, 'not_host');
  perform set_config('request.jwt.claim.sub', guest::text, true);
  assert public.get_player_summary(room) @> '{"submitted":false}';
  perform public.submit_answer(room, q[1], 3);
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'reveal', 0);
  perform pg_temp.expect_denied('get_room_report', room, 'room_not_finished');

  -- 정답과 오답 학생은 서로의 제출 내역을 볼 수 없습니다.
  perform set_config('request.jwt.claim.sub', guest::text, true);
  summary := public.get_player_summary(room);
  assert summary @> '{"status":"revealed","prompt":"문제 1","selected_text":"라","is_correct":false,
    "points":0,"score":0,"streak":0,"correct_count":0}';
  -- 정오표는 배열 순서와 길이를 함께 검사합니다. 정답 true, 오답 false, 미제출 null.
  assert summary->'marks' = '[false]'::jsonb;
  -- 트랜잭션 내 입장 시각이 같으므로 동점이면 player_id 순입니다.
  assert (summary->>'rank')::int = (case when guest < silent then 2 else 3 end);
  assert not jsonb_path_exists(summary, '$.**.correct_index');
  assert not exists (select from public.submissions where room_id = room and player_id <> guest);
  assert not exists (select correct_index from public.questions where quiz_set_id = quiz);
  perform set_config('request.jwt.claim.sub', student::text, true);
  summary := public.get_player_summary(room);
  assert summary @> '{"status":"revealed","selected_text":"나","is_correct":true,
    "points":1375,"score":1375,"streak":1,"correct_count":1,"rank":1}';
  assert summary->'marks' = '[true]'::jsonb;
  assert not jsonb_path_exists(summary, '$.**.correct_index');

  -- 2번은 학생만 정답. 기본 1000 + 속도 125 + 연속 100점.
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'next', 0);
  reset role;
  update public.game_rooms set question_started_at = now() - interval '15 seconds' where id = room;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert public.get_player_summary(room) @> '{"current_question_index":1,"submitted":false,"marks":null}';
  perform public.submit_answer(room, q[2], 1);
  assert public.get_player_summary(room) @> '{"submitted":true,"score":null,"streak":null,"rank":null,"marks":null}';
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'reveal', 1);
  perform set_config('request.jwt.claim.sub', student::text, true);
  summary := public.get_player_summary(room);
  assert summary @> '{"points":1225,"score":2600,"streak":2,"correct_count":2}';
  assert summary->'marks' = '[true,true]'::jsonb;

  -- 3번은 게스트만 정답. 4번은 출제하지 않고 조기 종료합니다.
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'next', 1);
  reset role;
  update public.game_rooms set question_started_at = now() - interval '8 seconds' where id = room;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', guest::text, true);
  perform public.submit_answer(room, q[3], 1);
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'reveal', 2);
  perform set_config('request.jwt.claim.sub', student::text, true);
  summary := public.get_player_summary(room);
  assert summary @> '{"status":"revealed","prompt":"문제 3","submitted":false,
    "selected_text":null,"is_correct":null,"points":null,"streak":0,"score":2600,"correct_count":2,"question_count":3}';
  assert summary->'marks' = '[true,true,null]'::jsonb;
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(room, 'finish', 2);
  perform public.delete_quiz(quiz);
  report := public.get_room_report(room);
  assert report @> jsonb_build_object('room_id', room, 'pin', room_pin, 'title', '한글 퀴즈', 'question_count', 3);
  assert jsonb_array_length(report->'players') = 3;
  assert report #> '{players,0}' @> jsonb_build_object('player_id', student, 'nickname', '학생', 'score', 2600,
    'correct_count', 2, 'answered_count', 2, 'avg_response_ms', 10000);
  assert report #> '{players,1}' @> jsonb_build_object('player_id', guest, 'nickname', '게스트', 'score', 1300,
    'correct_count', 1, 'answered_count', 2, 'avg_response_ms', 6500);
  assert report #> '{players,2}' @> '{"nickname":"미응답","score":0,"correct_count":0,
    "answered_count":0,"avg_response_ms":null}';
  assert jsonb_array_length(report->'questions') = 3;
  assert report #> '{questions,0}' @> '{"position":0,"prompt":"문제 1","correct_count":1,"answered_count":2}';
  assert report #> '{questions,1}' @> '{"position":1,"prompt":"문제 2","correct_count":1,"answered_count":1}';
  assert report #> '{questions,2}' @> '{"position":2,"prompt":"문제 3","correct_count":1,"answered_count":1}';

  perform set_config('request.jwt.claim.sub', other_teacher::text, true);
  perform pg_temp.expect_denied('get_room_report', room, 'not_host');
  perform set_config('request.jwt.claim.sub', kicked::text, true);
  perform pg_temp.expect_denied('get_player_summary', room, 'not_a_player');
  perform set_config('request.jwt.claim.sub', guest::text, true);
  perform pg_temp.expect_denied('get_room_report', room, 'not_host');
  summary := public.get_player_summary(room);
  assert summary @> '{"status":"finished","score":1300,"rank":2,"player_count":3,"correct_count":1,
    "question_count":3,"selected_text":null,"is_correct":null,"prompt":null,"points":null}';
  assert summary->'marks' = '[false,null,true]'::jsonb;
  assert not jsonb_path_exists(summary, '$.**.correct_index');

  -- 시작 전 종료와 전원 미응답은 모두 제출 0건이지만 출제 수가 다릅니다.
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  quiz := public.save_quiz(null, '무응답 테스트',
    '[{"prompt":"질문","options":["예","아니요"],"correct_index":0,"time_limit_seconds":20,"base_points":1000}]');
  room_pin := public.create_game_room(quiz);
  select id into strict cancelled from public.game_rooms where pin = room_pin;
  perform public.advance_room_state(cancelled, 'finish', 0);
  report := public.get_room_report(cancelled);
  assert report @> '{"question_count":0}';
  assert report->'questions' = '[]'::jsonb and report->'players' = '[]'::jsonb;
  room_pin := public.create_game_room(quiz);
  perform set_config('request.jwt.claim.sub', student::text, true);
  unanswered := public.join_room(room_pin, '학생');
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform public.advance_room_state(unanswered, 'start', 0);
  perform public.advance_room_state(unanswered, 'reveal', 0);
  perform public.advance_room_state(unanswered, 'finish', 0);
  report := public.get_room_report(unanswered);
  assert report @> '{"question_count":1,"questions":[{"position":0,"correct_count":0,"answered_count":0}]}';
  perform set_config('request.jwt.claim.sub', student::text, true);
  summary := public.get_player_summary(unanswered);
  assert summary @> '{"score":0,"rank":1,"correct_count":0,"question_count":1}';
  assert summary->'marks' = '[null]'::jsonb;
end
$test$;

select 'Results SQL checks passed' as result;
rollback;

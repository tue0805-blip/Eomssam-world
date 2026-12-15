-- 001_init.sql 적용 후 테스트 프로젝트의 SQL Editor에서 postgres로 전체 실행합니다.
-- 실제 계정 없이 JWT의 sub와 DB 역할을 바꿔 검사하며 모든 변경은 롤백합니다.
begin;
set local plpgsql.check_asserts = on;

do $test$
declare
  teacher uuid := gen_random_uuid();
  other_teacher uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  quiz uuid;
  room uuid;
  room_pin text;
  q uuid[];
  active record;
  result record;
begin
  assert (select count(*) = 2 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public'
          and tablename in ('game_rooms', 'room_players')), 'Realtime publication';
  assert not has_function_privilege('anon', 'public.submit_answer(uuid,uuid,int)', 'execute');
  assert not has_column_privilege('authenticated', 'public.room_players', 'score', 'update');
  assert not has_column_privilege('authenticated', 'public.game_rooms', 'question_started_at', 'update');
  assert not has_column_privilege('authenticated', 'public.submissions', 'points', 'insert');
  assert not has_column_privilege('authenticated', 'public.profiles', 'role', 'update');

  insert into auth.users (id, raw_user_meta_data, is_anonymous)
    values (teacher, '{}', false), (other_teacher, '{}', false),
           (student, '{"role":"teacher"}', false), (guest, '{}', true);
  assert (select role = 'student' from public.profiles where id = student), 'Metadata must not grant teacher access';
  update public.profiles set role = 'teacher' where id in (teacher, other_teacher);
  loop
    room_pin := lpad(floor(random() * 1000000)::text, 6, '0');
    exit when not exists (select from public.game_rooms where pin = room_pin);
  end loop;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  insert into public.quiz_sets (title) values ('테스트 퀴즈') returning id into quiz;
  insert into public.questions (quiz_set_id, position, prompt, options, correct_index, time_limit_seconds)
    select quiz, i, '문항 ' || i, array['가','나'], i % 2, 30 from generate_series(0, 3) i;
  select array_agg(id order by position) into q from public.questions where quiz_set_id = quiz;
  assert array_length(q, 1) = 4;
  insert into public.game_rooms (quiz_set_id, pin) values (quiz, room_pin) returning id into room;

  perform set_config('request.jwt.claim.sub', student::text, true);
  assert not exists (select from public.game_rooms where id = room), 'Room visible before join';
  assert public.join_room(room_pin, '학생') = room;
  assert public.join_room(room_pin, '학생') = room;
  assert not exists (select from public.get_active_question(room)), 'Waiting room exposed a question';
  begin
    perform correct_index from public.questions where quiz_set_id = quiz;
    assert not found, 'Student saw correct_index';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.game_rooms set status = 'playing' where id = room;
    assert not found, 'Student started a room';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', other_teacher::text, true);
  update public.game_rooms set status = 'playing' where id = room;
  assert not found, 'Another teacher started a room';

  perform set_config('request.jwt.claim.sub', teacher::text, true);
  update public.game_rooms set status = 'playing' where id = room;
  assert found;
  perform set_config('request.jwt.claim.sub', guest::text, true);
  assert not exists (select from public.get_active_question(room)), 'Question visible before join';
  begin
    perform public.submit_answer(room, q[1], 0);
    raise exception 'Nonmember submitted';
  exception when raise_exception then
    assert sqlerrm = 'not_a_player', sqlerrm;
  end;
  assert public.join_room(room_pin, '게스트') = room;
  perform public.submit_answer(room, q[1], 0);

  perform set_config('request.jwt.claim.sub', student::text, true);
  update public.game_rooms set current_question_index = 1 where id = room;
  assert not found, 'Student advanced a room';
  select * into strict active from public.get_active_question(room);
  assert active.id = q[1] and active.options = array['가','나'];
  assert active.server_time = now() and active.question_started_at = now();
  assert not (to_jsonb(active) ? 'correct_index'), 'RPC disclosed answer';
  assert (select count(*) = 2 from public.room_players where room_id = room), 'Leaderboard missing';
  assert not exists (select from public.submissions where room_id = room), 'Another player’s answer is visible';
  begin
    perform public.submit_answer(room, q[2], 1);
    raise exception 'Future answer accepted';
  exception when raise_exception then
    assert sqlerrm = 'question_not_active', sqlerrm;
  end;
  begin
    perform public.submit_answer(room, q[1], 2);
    raise exception 'Out-of-range index accepted';
  exception when raise_exception then
    assert sqlerrm = 'invalid_option', sqlerrm;
  end;

  -- now()는 트랜잭션 시작 시각으로 고정됩니다. 첫 정답은 속도 점수 500점 전부를 받습니다.
  select * into strict result from public.submit_answer(room, q[1], 0);
  assert result.is_correct and result.points = 1500 and result.score = 1500 and result.streak = 1;
  begin
    perform public.submit_answer(room, q[1], 1);
    raise exception 'Duplicate accepted';
  exception when unique_violation then null;
  end;
  assert (select count(*) = 1 from public.submissions where room_id = room and player_id = student);
  assert (select score = 1500 and streak = 1 from public.room_players where room_id = room and player_id = student);

  perform set_config('request.jwt.claim.sub', teacher::text, true);
  update public.game_rooms set current_question_index = 1 where id = room;
  reset role;
  update public.game_rooms set question_started_at = now() - interval '15 seconds' where id = room;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', student::text, true);
  begin
    perform public.submit_answer(room, q[1], 0);
    raise exception 'Stale answer accepted';
  exception when raise_exception then
    assert sqlerrm = 'question_not_active', sqlerrm;
  end;
  select * into strict result from public.submit_answer(room, q[2], 1);
  assert result.points = 1350 and result.score = 2850 and result.streak = 2, 'Speed or streak bonus';

  perform set_config('request.jwt.claim.sub', teacher::text, true);
  update public.game_rooms set current_question_index = 2 where id = room;
  perform set_config('request.jwt.claim.sub', student::text, true);
  select * into strict result from public.submit_answer(room, q[3], 1);
  assert not result.is_correct and result.points = 0 and result.score = 2850 and result.streak = 0;
  assert (select sum(points) = 2850 from public.submissions where room_id = room and player_id = student);
  perform set_config('request.jwt.claim.sub', guest::text, true);
  select * into strict result from public.submit_answer(room, q[3], 0);
  assert result.streak = 1 and result.points = 1500, 'Skipped question must break streak';

  perform set_config('request.jwt.claim.sub', teacher::text, true);
  update public.game_rooms set current_question_index = 3 where id = room;
  reset role;
  update public.game_rooms set question_started_at = now() - interval '31 seconds' where id = room;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert not exists (select from public.get_active_question(room));
  begin
    perform public.submit_answer(room, q[4], 1);
    raise exception 'Late answer accepted';
  exception when raise_exception then
    assert sqlerrm = 'time_expired', sqlerrm;
  end;
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  update public.game_rooms set status = 'finished' where id = room;
  assert found;
  perform set_config('request.jwt.claim.sub', student::text, true);
  assert not exists (select from public.get_active_question(room));
end
$test$;

select 'Quiz SQL checks passed' as result;
rollback;

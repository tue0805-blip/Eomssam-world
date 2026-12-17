-- SQL Editor after all app migrations. All synthetic accounts are rolled back.
begin;
set local plpgsql.check_asserts = on;

create function pg_temp.expect_denied(expected text, statement text, arg uuid default null)
returns void language plpgsql security invoker as $$
begin
  execute statement using arg;
  assert false, 'Unexpected success ' || statement;
exception when others then
  assert sqlstate = expected or (sqlstate = 'P0001' and sqlerrm = expected),
    format('Expected %s, got %s (%s)', expected, sqlerrm, sqlstate);
end;
$$;

do $tests$
declare
  teacher uuid := gen_random_uuid();
  me uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  meta jsonb := '{"student_code":"9959901","display_name":"김 별","class_name":"5학년 99반",
    "privacy_agreed":true,"privacy_consent_version":"v1","role":"teacher","approval_status":"approved","total_xp":999}'::jsonb;
  quiz uuid;
  classic uuid;
  treasure uuid;
  q uuid;
  classic_pin text;
  gold_pin text;
begin
  assert exists (select from pg_publication_tables where pubname = 'supabase_realtime'
    and schemaname = 'public' and tablename = 'profiles');
  assert not has_table_privilege('anon','public.profiles','select');
  assert not has_any_column_privilege('authenticated','public.profiles','update');
  assert not has_function_privilege('authenticated','quiz_private.join_room(text,text)','execute');
  assert not has_function_privilege('authenticated','quiz_private.lock_gold_room(uuid,boolean)','execute');
  assert not has_function_privilege('anon','public.bulk_approve_students(uuid[])','execute');
  perform pg_temp.expect_denied('privacy_required',
    'insert into auth.users(id,email) values(gen_random_uuid(),''9959901@student.eomssam.local'')');
  perform pg_temp.expect_denied('privacy_required',format(
    'insert into auth.users(id,email,raw_user_meta_data) values(gen_random_uuid(),''9959901@student.eomssam.local'',%L)',
    meta || '{"privacy_agreed":"true"}'::jsonb));
  perform pg_temp.expect_denied('privacy_required',format(
    'insert into auth.users(id,email,raw_user_meta_data) values(gen_random_uuid(),''9959901@student.eomssam.local'',%L)',
    meta || '{"privacy_agreed":false}'::jsonb));
  perform pg_temp.expect_denied('invalid_class',format(
    'insert into auth.users(id,email,raw_user_meta_data) values(gen_random_uuid(),''9959901@student.eomssam.local'',%L)',
    meta || '{"class_name":"1학년 1반"}'::jsonb));
  perform pg_temp.expect_denied('invalid_student_code',format(
    'insert into auth.users(id,email,raw_user_meta_data) values(gen_random_uuid(),''9959904@student.eomssam.local'',%L)',meta));
  perform pg_temp.expect_denied('invalid_student_name',format(
    'insert into auth.users(id,email,raw_user_meta_data) values(gen_random_uuid(),''9959901@student.eomssam.local'',%L)',
    meta || '{"display_name":"이 "}'::jsonb));

  insert into auth.users(id,email,raw_app_meta_data,is_anonymous)
    values(teacher,teacher::text || '@test.invalid','{"staff_account":true}',false);
  update public.profiles set role = 'teacher', approval_status = 'approved' where id = teacher;
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous)
    values(me,'9959901@student.eomssam.local',meta,false),
          (other,'9959902@student.eomssam.local',meta || '{"student_code":"9959902"}'::jsonb,false),
          (guest,null,meta,true);
  assert (select student_code is null and display_name is null and approval_status='approved'
          from public.profiles where id = guest);
  perform pg_temp.expect_denied('23505',
    'update public.profiles set student_code = ''9959901'' where id = $1',other);
  perform pg_temp.expect_denied('student_identity_locked',
    'update auth.users set is_anonymous = false where id = $1',guest);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  assert (select count(*)=2 from public.profiles where id in (me,other,guest));
  quiz := public.save_quiz(null,'승인 테스트',
    '[{"prompt":"문제","options":["정답","오답"],"correct_index":0,"time_limit_seconds":60,"base_points":1000}]');
  select id into q from public.questions where quiz_set_id = quiz;
  classic_pin := public.create_game_room(quiz);
  gold_pin := public.create_gold_room(quiz,300,true);
  select id into classic from public.game_rooms where game_rooms.pin = classic_pin;
  select id into treasure from public.game_rooms where game_rooms.pin = gold_pin;
  perform pg_temp.expect_denied('student_not_found','select public.review_student_signup($1,''approved'')',teacher);
  perform pg_temp.expect_denied('student_not_found','select public.review_student_signup($1,''approved'')',guest);
  perform pg_temp.expect_denied('invalid_review_status','select public.review_student_signup($1,''other'')',me);
  perform pg_temp.expect_denied('invalid_student_name',
    'select public.review_student_signup($1,''approved'',null,''a '')',me);

  perform set_config('request.jwt.claim.sub',me::text,true);
  assert (select count(*)=1 from public.profiles);
  assert (select role='student' and approval_status='pending' and total_xp=0 and display_name='김별'
    and privacy_agreed_at is not null and privacy_consent_version='v1' from public.profiles);
  perform pg_temp.expect_denied('42501',
    'update public.profiles set approval_status=''approved'',role=''teacher'',total_xp=1');
  perform pg_temp.expect_denied('teacher_required','select public.review_student_signup($1,''approved'')',me);
  perform pg_temp.expect_denied('teacher_required','select public.bulk_approve_students(array[$1])',me);
  perform pg_temp.expect_denied('student_not_approved',format('select public.join_room(%L,''별'')',classic_pin));
  assert public.get_my_game_totals() is null;

  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.review_student_signup(me,'rejected','다시 확인');
  assert (select rejection_reason='다시 확인' and approved_at is null from public.profiles where id=me);
  perform pg_temp.expect_denied('invalid_student_list',format(
    'select public.bulk_approve_students(array[%L::uuid,%L::uuid])',me,other));
  assert (select approval_status='pending' from public.profiles where id=other);
  perform public.review_student_signup(me,'pending',null,'김 우 주');
  assert public.bulk_approve_students(array[me,other])=2;
  assert (select approved_by=teacher and approved_at is not null and display_name='김우주'
    and rejection_reason is null from public.profiles where id=me);
  perform set_config('request.jwt.claim.sub',me::text,true);
  assert public.join_room(classic_pin,'사칭')=classic;
  assert public.join_room(gold_pin,'사칭')=treasure;
  assert (select count(*)=2 from public.room_players where player_id=me and nickname='김우주');
  perform set_config('request.jwt.claim.sub',guest::text,true);
  assert public.join_room(classic_pin,'손님')=classic;

  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.advance_room_state(classic,'start',0);
  perform public.start_gold_quest(treasure);
  perform public.review_student_signup(me,'rejected','선생님에게 문의');
  perform set_config('request.jwt.claim.sub',me::text,true);
  assert not exists (select from public.game_rooms);
  assert not exists (select from public.room_players);
  assert not exists (select from public.get_active_question(classic));
  assert not public.has_submitted(classic);
  perform pg_temp.expect_denied('student_not_approved',format('select public.join_room(%L,''김별'')',classic_pin));
  perform pg_temp.expect_denied('student_not_approved','select public.submit_answer($1,gen_random_uuid(),0)',classic);
  perform pg_temp.expect_denied('not_a_player','select public.get_player_summary($1)',classic);
  perform pg_temp.expect_denied('student_not_approved','select public.get_next_gold_question($1)',treasure);
  perform pg_temp.expect_denied('student_not_approved','select public.submit_gold_answer($1,gen_random_uuid(),0)',treasure);
  perform pg_temp.expect_denied('student_not_approved','select public.open_gold_chest($1,gen_random_uuid(),0)',treasure);
  perform pg_temp.expect_denied('student_not_approved','select public.resolve_chest_target($1,gen_random_uuid(),gen_random_uuid())',treasure);
  perform pg_temp.expect_denied('not_host','select public.finish_gold_quest($1)',treasure);

  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.review_student_signup(me,'approved',null,'김지구');
  perform set_config('request.jwt.claim.sub',me::text,true);
  perform public.submit_answer(classic,q,0);
  assert (public.get_next_gold_question(treasure)->>'state')='question';
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.advance_room_state(classic,'reveal',0);
  perform public.advance_room_state(classic,'finish',0);
  perform public.finish_gold_quest(treasure,true);
  perform set_config('request.jwt.claim.sub',me::text,true);
  assert (public.get_my_game_totals() @> '{"classic_games":1,"gold_games":1,"gold":0}'::jsonb);
  assert (public.get_my_game_totals()->>'classic_points')::int >= 1000;
  reset role;
end;
$tests$;
select 'Student approval SQL checks passed' as result;
rollback;

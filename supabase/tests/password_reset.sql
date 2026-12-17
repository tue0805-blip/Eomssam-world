-- Isolated test project only. All accounts and simulated Auth changes roll back.
begin;
set local plpgsql.check_asserts = on;

do $test$
declare
  teacher uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  other_student uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  request uuid;
  issued timestamptz;
  quiz uuid;
  pin_code text;
  room uuid;
begin
  assert not has_function_privilege('anon','public.clear_must_change_password()','execute');
  assert not has_function_privilege('authenticated','public.begin_student_password_reset(uuid,uuid)','execute');
  assert not has_function_privilege('authenticated','public.finish_student_password_reset(uuid,uuid)','execute');
  assert not has_table_privilege('authenticated','quiz_private.student_password_state','select');
  assert not has_any_column_privilege('authenticated','public.profiles','update');

  insert into auth.users(id,email,raw_app_meta_data,is_anonymous)
    values (teacher,teacher::text || '@test.invalid','{"staff_account":true}',false);
  update public.profiles set role = 'teacher', approval_status = 'approved' where id = teacher;
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (student,'9959801@student.eomssam.local','{"student_code":"9959801","display_name":"학생가",
      "class_name":"5학년 98반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (other_student,'9959802@student.eomssam.local','{"student_code":"9959802","display_name":"학생나",
      "class_name":"5학년 98반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (guest,null,'{}',true);
  assert (select not must_change_password and password_reset_at is null from public.profiles where id=student);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.review_student_signup(student,'approved');
  quiz := public.save_quiz(null,'암호 테스트',
    '[{"prompt":"질문","options":["가","나"],"correct_index":0,"time_limit_seconds":60,"base_points":100}]');
  pin_code := public.create_game_room(quiz);
  perform set_config('request.jwt.claim.sub',student::text,true);
  room := public.join_room(pin_code,'별');
  perform set_config('request.jwt.claim.sub',guest::text,true);
  assert public.join_room(pin_code,'익명')=room;
  reset role;

  set local role service_role;
  begin
    perform public.begin_student_password_reset(student,other_student);
    assert false;
  exception when raise_exception then assert sqlerrm = 'teacher_required'; end;
  begin
    perform public.begin_student_password_reset(teacher,teacher);
    assert false;
  exception when raise_exception then assert sqlerrm = 'invalid_student'; end;
  begin
    perform public.begin_student_password_reset(guest,teacher);
    assert false;
  exception when raise_exception then assert sqlerrm = 'invalid_student'; end;

  request := public.begin_student_password_reset(student,teacher);
  begin
    perform public.begin_student_password_reset(student,teacher);
    assert false;
  exception when raise_exception then assert sqlerrm = 'reset_in_progress'; end;
  assert public.finish_student_password_reset(student,request) is null;
  reset role;
  assert (select not must_change_password from public.profiles where id=student);

  request := public.begin_student_password_reset(student,teacher);
  -- Synthetic values stand in for Auth's hashes. No actual password is used.
  update auth.users set encrypted_password = gen_random_uuid()::text where id=student;
  assert (select must_change_password and password_reset_by=teacher and password_reset_at=now()
    from public.profiles where id=student);
  issued := public.finish_student_password_reset(student,request);
  assert issued is not null;
  update auth.users set raw_user_meta_data='{}', encrypted_password=encrypted_password where id=student;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',other_student::text,true);
  perform public.clear_must_change_password();
  perform set_config('request.jwt.claim.sub',student::text,true);
  assert not exists (select from public.game_rooms where id=room);
  begin
    perform public.clear_must_change_password();
    assert false;
  exception when raise_exception then assert sqlerrm = 'password_change_required'; end;
  begin
    perform public.join_room(pin_code,'별');
    assert false;
  exception when raise_exception then assert sqlerrm = 'password_change_required'; end;
  begin
    perform public.get_next_gold_question(room);
    assert false;
  exception when raise_exception then assert sqlerrm = 'password_change_required'; end;
  reset role;

  -- Reissuing a password invalidates evidence of an older change.
  update auth.users set encrypted_password = gen_random_uuid()::text where id=student;
  request := public.begin_student_password_reset(student,teacher);
  update auth.users set encrypted_password = gen_random_uuid()::text where id=student;
  perform public.finish_student_password_reset(student,request);
  begin
    perform public.clear_must_change_password();
    assert false;
  exception when raise_exception then assert sqlerrm = 'password_change_required'; end;
  update auth.users set encrypted_password = gen_random_uuid()::text where id=student;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',other_student::text,true);
  perform public.clear_must_change_password();
  perform set_config('request.jwt.claim.sub',student::text,true);
  assert (select must_change_password from public.profiles where id=student);
  perform public.clear_must_change_password();
  perform public.clear_must_change_password();
  assert (select not must_change_password and password_reset_at=issued and password_reset_by=teacher
     and approved_by=teacher and approval_status='approved' and role='student' from public.profiles where id=student);
  assert public.join_room(pin_code,'별')=room;
  reset role;

  request := public.begin_student_password_reset(other_student,teacher);
  update auth.users set encrypted_password=gen_random_uuid()::text where id=other_student;
  perform public.finish_student_password_reset(other_student,request);
  update auth.users set encrypted_password=gen_random_uuid()::text where id=other_student;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',other_student::text,true);
  perform public.clear_must_change_password();
  assert (select not must_change_password and approval_status='pending' and approved_by is null
    from public.profiles where id=other_student);
  begin
    perform public.join_room(pin_code,'별');
    assert false;
  exception when raise_exception then assert sqlerrm = 'student_not_approved'; end;
  reset role;
end;
$test$;
select 'Password reset SQL checks passed' as result;
rollback;

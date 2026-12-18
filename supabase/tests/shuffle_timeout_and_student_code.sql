-- Run as postgres in a disposable test project after 010_student_admin_read.sql.
begin;
set local plpgsql.check_asserts = on;

do $test$
declare
  teacher uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  request uuid;
  quiz uuid;
  pin_code text;
  room uuid;
  stage jsonb;
  result jsonb;
  ticket uuid;
  deadline timestamptz;
  mode int;
  timeout_sec int;
begin
  assert not has_function_privilege('anon','public.expire_chest_target(uuid)','execute');
  assert not has_function_privilege('authenticated','public.begin_student_code_change(uuid,uuid,text,text)','execute');
  assert not has_function_privilege('authenticated','quiz_private.get_battle_arena(uuid)','execute');
  assert not has_table_privilege('authenticated','public.gold_chest_offers','select,insert,update,delete');
  assert not has_table_privilege('authenticated','quiz_private.student_code_changes','select,insert,update,delete');

  insert into auth.users(id,email,raw_app_meta_data,is_anonymous)
    values (teacher,teacher::text || '@test.invalid','{"staff_account":true}',false);
  update public.profiles set role='teacher', approval_status='approved' where id=teacher;
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (student,'9959801@student.eomssam.local','{"student_code":"9959801","display_name":"연구원",
      "class_name":"5학년 98반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (other_id,'9959802@student.eomssam.local','{"student_code":"9959802","display_name":"탐험가",
      "class_name":"5학년 98반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (guest,null,'{}',true);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.review_student_signup(student,'approved');
  quiz := public.save_quiz(null,'선지 순서','[
    {"prompt":"지구의 위성","options":["태양","달","화성"],"correct_index":1,"time_limit_seconds":60,"base_points":1000}]');
  pin_code := public.create_game_room(quiz,false);
  assert (select not shuffle_choices and steal_swap_timeout_sec=15 from public.game_rooms where pin=pin_code);
  pin_code := public.create_battle_royale_room(quiz,1,true);
  perform set_config('request.jwt.claim.sub',student::text,true);
  room := public.join_room(pin_code,'');
  perform set_config('request.jwt.claim.sub',guest::text,true);
  perform public.join_room(pin_code,'손님');
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.start_battle_royale_room(room);
  perform public.begin_battle_question(room);
  assert public.get_battle_arena(room)->>'correct_answer' is null;
  perform set_config('request.jwt.claim.sub',student::text,true);
  stage := public.get_my_battle_state(room);
  assert stage::text !~ 'correct_answer|correct_index';
  ticket := (stage#>>'{match,id}')::uuid;
  perform public.submit_battle_answer(room,ticket,1);
  perform set_config('request.jwt.claim.sub',guest::text,true);
  perform public.submit_battle_answer(room,ticket,0);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.resolve_battle_round(room);
  assert public.get_battle_arena(room)->>'correct_answer'='달';

  begin
    perform public.create_gold_room(quiz,300,true,true,4);
    assert false;
  exception when check_violation then null; end;
  for mode in 1..7 loop
    timeout_sec := case when mode=5 then 0 else 15 end;
    perform set_config('request.jwt.claim.sub',teacher::text,true);
    pin_code := public.create_gold_room(quiz,300,true,false,timeout_sec);
    assert (select not shuffle_choices and steal_swap_timeout_sec=timeout_sec from public.game_rooms where pin=pin_code);
    perform set_config('request.jwt.claim.sub',student::text,true);
    room := public.join_room(pin_code,'');
    perform set_config('request.jwt.claim.sub',guest::text,true);
    perform public.join_room(pin_code,'손님');
    perform set_config('request.jwt.claim.sub',teacher::text,true);
    perform public.start_gold_quest(room);
    perform set_config('request.jwt.claim.sub',student::text,true);
    stage := public.get_next_gold_question(room);
    assert stage->>'question_id' is not null and stage->>'answered_count'='0';
    assert stage::text !~ 'correct_index';
    result := public.submit_gold_answer(room,(stage->>'attempt_id')::uuid,1);
    ticket := (result->>'offer_id')::uuid;
    reset role;
    update public.room_players set gold=200 where room_id=room and player_id=guest;
    update quiz_private.gold_turns set chests='[{"kind":"steal_10"},{"kind":"steal_25"},{"kind":"swap"}]'
      where offer_id=ticket;
    if mode>=6 then update public.game_rooms set ends_at=now()+interval '7 seconds' where id=room; end if;
    set local role authenticated;
    result := public.open_gold_chest(ticket,(mode-1)%3);
    assert result->>'status'='awaiting_target';
    deadline := (result->>'target_expires_at')::timestamptz;
    if mode=5 then assert deadline is null;
    elsif mode>=6 then assert deadline=now()+interval '7 seconds';
    else assert deadline=now()+interval '15 seconds'; end if;
    assert public.expire_chest_target(ticket) @> '{"expired":false}';
    assert public.get_next_gold_question(room)->>'target_expires_at' is not distinct from result->>'target_expires_at';
    perform set_config('request.jwt.claim.sub',guest::text,true);
    begin
      perform public.expire_chest_target(ticket);
      assert false;
    exception when raise_exception then assert sqlerrm='stale_offer'; end;
    perform set_config('request.jwt.claim.sub',student::text,true);
    if mode=7 then
      -- Reconnect after both the room and the capped offer expired.
      reset role;
      update public.game_rooms set ends_at=now() where id=room;
      update public.gold_chest_offers set target_expires_at=now() where offer_id=ticket;
      set local role authenticated;
      assert public.get_next_gold_question(room) @> '{"state":"finished"}';
      reset role;
      assert (select status='resolved' and timed_out from public.gold_chest_offers where offer_id=ticket);
      assert not exists (select from public.room_events where room_id=room);
      continue;
    elsif mode <= 4 then
      reset role;
      deadline := now() - case when mode=4 then interval '1 second' else interval '2 seconds' end;
      update public.gold_chest_offers set target_expires_at=deadline where offer_id=ticket;
      set local role authenticated;
      -- Reopening through the legacy overload cannot extend a deadline.
      assert (public.open_gold_chest(room,ticket,(mode-1)%3)->>'target_expires_at')::timestamptz=deadline;
    end if;
    if mode=1 then assert public.expire_chest_target(ticket) @> '{"expired":true}';
    elsif mode=2 then assert public.resolve_chest_target(room,ticket,guest) @> '{"timed_out":true}';
    elsif mode>=4 then
      result := public.resolve_chest_target(ticket,guest);
      assert (result->>'gold_delta')::int=(array[20,50,200])[mode-3];
    end if;
    -- Mode 3 models reconnecting after doing nothing.
    result := public.get_next_gold_question(room);
    assert result @> '{"state":"question","answered_count":1}';
    assert stage->>'attempt_id' <> result->>'attempt_id' and stage->>'question_id'=result->>'question_id';
    reset role;
    assert (select status='resolved' and timed_out=(mode<=3) from public.gold_chest_offers where offer_id=ticket);
    assert (select sum(gold)=200 from public.room_players where room_id=room);
    assert (select count(*)=case when mode<=3 then 0 else 1 end from public.room_events where room_id=room);
    if mode<=3 then assert (select gold=0 from public.room_players where room_id=room and player_id=student); end if;
    set local role authenticated;
  end loop;
  reset role;

  -- A forged metadata change cannot authorize an email edit.
  begin
    update auth.users set email='2610305@student.eomssam.local' where id=student;
    assert false;
  exception when raise_exception then assert sqlerrm='student_identity_locked'; end;
  update public.profiles set avatar_id='robot',total_xp=777,must_change_password=true where id=student;
  set local role service_role;
  -- Exercise the same column grants used by the Edge Function before calling
  -- the security-definer RPC. BYPASSRLS does not imply table privileges.
  assert (select role='student' and student_code='9959801' and class_name='5학년 98반'
    and display_name='연구원' from public.profiles where id=student);
  assert (select id=other_id from public.profiles where student_code='9959802' and id<>student);
  begin
    perform public.begin_student_code_change(student,guest,'9959801','2610305');
    assert false;
  exception when raise_exception then assert sqlerrm='teacher_required'; end;
  begin
    perform public.begin_student_code_change(student,teacher,'9959801','2610005');
    assert false;
  exception when raise_exception then assert sqlerrm='invalid_student_code'; end;
  begin
    perform public.begin_student_code_change(student,teacher,'9959801','9959802');
    assert false;
  exception when raise_exception then assert sqlerrm='duplicate_student_code'; end;
  request := public.begin_student_code_change(student,teacher,'9959801','2610305');
  begin
    perform public.begin_student_code_change(student,teacher,'9959801','2610405');
    assert false;
  exception when raise_exception then assert sqlerrm='code_change_in_progress'; end;
  reset role;
  -- Force a unique-index failure after the reservation and prove Auth rolled back.
  update public.profiles set student_code='2610305' where id=other_id;
  begin
    update auth.users set email='2610305@student.eomssam.local' where id=student;
    assert false;
  exception when unique_violation then null; end;
  assert (select email='9959801@student.eomssam.local' and raw_user_meta_data->>'student_code'='9959801' from auth.users where id=student);
  assert (select student_code='9959801' from public.profiles where id=student);
  update public.profiles set student_code='9959802' where id=other_id;
  update auth.users set email='2610305@student.eomssam.local' where id=student;
  assert (select raw_user_meta_data @> '{"student_code":"2610305","class_name":"1학년 3반","privacy_agreed":true}' from auth.users where id=student);
  set local role service_role;
  assert (select role='student' and student_code='2610305' and class_name='1학년 3반'
    and display_name='연구원' from public.profiles where id=student);
  reset role;
  assert (select student_code='2610305' and class_name='1학년 3반' and avatar_id='robot'
    and total_xp=777 and approval_status='approved' and must_change_password from public.profiles where id=student);
  assert not exists (select from quiz_private.student_code_changes where student_id=student);
  assert exists (select from public.room_players where player_id=student and final_rank=1);
end;
$test$;
rollback;

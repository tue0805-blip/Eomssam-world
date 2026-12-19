-- Run after 012 on a disposable test database as postgres. All changes roll back.
begin;
set local plpgsql.check_asserts = on;

create function pg_temp.room_denied(statement text, expected text, a uuid, b uuid default null)
returns void language plpgsql as $$
begin
  execute statement using a,b;
  assert false, 'unexpected success: ' || statement;
exception when raise_exception then
  assert sqlerrm=expected, sqlerrm || ' instead of ' || expected;
end;
$$;

do $test$
declare
  teacher uuid := gen_random_uuid();
  host uuid := gen_random_uuid();
  peer uuid := gen_random_uuid();
  third uuid := gen_random_uuid();
  other_grade uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  quiz uuid;
  game uuid;
  card jsonb;
  attempt jsonb;
  choice uuid;
  match_id uuid;
  code text;
  questions jsonb := '[{"prompt":"물이 얼면?","options":["얼음","수증기"],"correct_index":0,
      "time_limit_seconds":10,"base_points":1000}]';
begin
  assert public.extract_grade_key('2610201','')='261';
  assert public.extract_grade_key('261','2학년 3반')='2학년';
  assert public.extract_grade_key(null,null)='';
  assert not has_function_privilege('authenticated','quiz_private.join_teacher_room(text,text)','execute');
  assert not has_function_privilege('anon','public.get_grade_student_rooms()','execute');
  assert not has_column_privilege('authenticated','public.game_rooms','host_type','update');
  assert not has_column_privilege('authenticated','public.quiz_sets','is_student_playable','update');
  insert into auth.users(id,email,raw_app_meta_data,is_anonymous)
    values(teacher,teacher::text||'@test.invalid','{"staff_account":true}',false);
  update public.profiles set role='teacher' where id=teacher;
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (guest,null,'{}',true),
    (host,'9959801@student.eomssam.local','{"student_code":"9959801","display_name":"별연구원",
      "class_name":"5학년 98반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (peer,'9959902@student.eomssam.local','{"student_code":"9959902","display_name":"달연구원",
      "class_name":"5학년 99반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (third,'9959903@student.eomssam.local','{"student_code":"9959903","display_name":"김탐험",
      "class_name":"5학년 99반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (other_grade,'9969801@student.eomssam.local','{"student_code":"9969801","display_name":"과학자",
      "class_name":"6학년 98반","privacy_agreed":true,"privacy_consent_version":"v1"}',false);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.bulk_approve_students(array[host,peer,other_grade]);
  quiz := public.save_quiz(null,'자유 대전 과학',questions);
  perform public.toggle_quiz_student_playable(quiz,false);
  perform set_config('request.jwt.claim.sub',host::text,true);
  assert not exists (select from public.get_student_playable_quizzes() where id=quiz);
  perform pg_temp.room_denied('select public.create_student_room($1,''classic'')',
    '학생이 사용할 수 있는 퀴즈가 아닙니다.',quiz);
  perform pg_temp.room_denied('select public.toggle_quiz_student_playable($1,true)','teacher_required',quiz);
  perform pg_temp.room_denied('select public.update_student_room_settings(true,true)','teacher_required',quiz);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.toggle_quiz_student_playable(quiz,true);
  perform public.update_student_room_settings(false,false);
  perform set_config('request.jwt.claim.sub',third::text,true);
  perform pg_temp.room_denied('select public.create_student_room($1,''classic'')','student_not_approved',quiz);
  perform set_config('request.jwt.claim.sub',host::text,true);
  perform pg_temp.room_denied('select public.create_student_room($1,''classic'')',
    '현재 선생님이 자유 방 개설을 잠시 닫아 두었습니다.',quiz);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.update_student_room_settings(true,false);
  perform public.review_student_signup(third,'approved');
  perform set_config('request.jwt.claim.sub',host::text,true);
  assert (select question_count=1 and not (to_jsonb(q) ? 'correct_index')
    from public.get_student_playable_quizzes() q where id=quiz);
  card := public.create_student_room(quiz,'classic',2);
  game := (card->>'room_id')::uuid;
  code := card->>'pin_code';
  assert code ~ '^[0-9]{6}$' and card->>'allowed_grade_key'='995';
  assert (select host_id=host and classic_auto_advance and classic_leaderboard_sec=5
    and auto_close_on_all_submitted and shuffle_choices from public.game_rooms where id=game);
  assert (select nickname='별연구원' from public.room_players where room_id=game and player_id=host);
  perform pg_temp.room_denied('select public.create_student_room($1,''classic'')',
    '이미 진행 중인 방이 있습니다. 기존 방을 닫은 뒤 새로 만들어 주세요.',quiz);
  perform pg_temp.room_denied('select public.kick_student_room_player($1,$2)','invalid_transition',game,host);
  perform set_config('request.jwt.claim.sub',other_grade::text,true);
  assert not exists (select from public.get_grade_student_rooms() c where c->>'room_id'=game::text);
  assert not exists (select from public.game_rooms where id=game);
  assert not exists (select from public.student_room_updates where grade_key='995');
  perform pg_temp.room_denied(format('select public.join_game_room(%L)',code),'같은 학년 학생만 입장할 수 있는 방입니다.',game);
  perform pg_temp.room_denied(format('select public.join_room(%L,''any'')',code),'같은 학년 학생만 입장할 수 있는 방입니다.',game);
  perform set_config('request.jwt.claim.sub',guest::text,true);
  perform pg_temp.room_denied(format('select public.join_game_room(%L)',code),
    '학생 개설 방은 승인된 학생 계정으로 로그인 후 입장할 수 있습니다.',game);
  perform set_config('request.jwt.claim.sub',third::text,true);
  perform public.join_game_room(code);
  perform set_config('request.jwt.claim.sub',peer::text,true);
  perform pg_temp.room_denied(format('select public.join_game_room(%L)',code),'정원이 가득 찼습니다.',game);
  perform set_config('request.jwt.claim.sub',host::text,true);
  perform public.kick_student_room_player(game,third);
  reset role;
  assert not exists (select from public.room_players where room_id=game and player_id=third);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',third::text,true);
  perform pg_temp.room_denied(format('select public.join_game_room(%L)',code),'player_kicked',game);
  perform set_config('request.jwt.claim.sub',peer::text,true);
  assert public.join_room(code,'거짓이름')=game;
  reset role;
  update public.profiles set student_code='9969902' where id=peer;
  set local role authenticated;
  assert not exists (select from public.game_rooms where id=game);
  perform pg_temp.room_denied('select public.get_student_room_roster($1)','not_a_player',game);
  perform pg_temp.room_denied(format('select public.join_game_room(%L)',code),'같은 학년 학생만 입장할 수 있는 방입니다.',game);
  reset role;
  update public.profiles set student_code='9959902',must_change_password=true where id=peer;
  set local role authenticated;
  perform pg_temp.room_denied('select public.get_grade_student_rooms()','password_change_required',game);
  assert not exists (select from public.game_rooms where id=game);
  reset role;
  update public.profiles set must_change_password=false where id=peer;
  set local role authenticated;
  perform pg_temp.room_denied('select public.tick_student_room($1)','not_host',game);
  perform pg_temp.room_denied('select public.close_student_room($1)','not_host',game);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  select c into strict card from public.get_grade_student_rooms() c where c->>'room_id'=game::text;
  assert card#>>'{participants,1,display_name}'='달연구원' and card#>>'{participants,1,class_name}'='5학년 99반';
  perform set_config('request.jwt.claim.sub',host::text,true);
  select c into strict card from public.get_grade_student_rooms() c where c->>'room_id'=game::text;
  assert card#>>'{participants,1,display_name}'='달OO원'
    and card::text !~ 'class_name|student_code|달연구원|별연구원|correct_index';
  assert public.get_student_room_roster(game)::text !~ '달연구원|별연구원|correct_index';
  assert not exists (select from public.room_players where room_id=game and player_id=peer);
  assert not exists (select from public.questions where quiz_set_id=quiz);
  perform pg_temp.room_denied('select public.get_room_report($1)','not_host',game);
  perform pg_temp.room_denied('select public.get_battle_arena($1)','not_host',game);
  perform public.advance_room_state(game,'start',0);
  assert not public.tick_student_room(game);
  perform pg_temp.room_denied('select public.advance_room_state($1,''reveal'',0)','invalid_transition',game);
  select q.id into strict choice from public.get_active_question(game) q;
  assert public.get_student_room_roster(game)->'players'='[]'::jsonb;
  perform public.submit_answer(game,choice,0);
  assert not public.tick_student_room(game);
  perform set_config('request.jwt.claim.sub',peer::text,true);
  assert public.join_game_room(code)=game;
  perform public.submit_answer(game,choice,1);
  perform set_config('request.jwt.claim.sub',host::text,true);
  assert public.tick_student_room(game);
  assert not public.tick_student_room(game);
  assert (select status='revealed' from public.game_rooms where id=game);
  reset role;
  update public.game_rooms set student_phase_started_at=now()-interval '5 seconds' where id=game;
  set local role authenticated;
  assert public.tick_student_room(game);
  assert not public.tick_student_room(game);
  reset role;
  assert (select count(*)=2 from public.room_players where room_id=game and final_rank is not null and xp_awarded=0);
  assert (select total_xp=0 from public.profiles where id=host);

  -- Reusing a private quiz must not silently republish it.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.toggle_quiz_student_playable(quiz,false);
  quiz := public.save_quiz(quiz,'수정한 퀴즈',questions);
  assert (select not is_student_playable from public.quiz_sets where id=quiz);
  perform public.toggle_quiz_student_playable(quiz,true);
  perform public.update_student_room_settings(true,true);
  perform set_config('request.jwt.claim.sub',host::text,true);
  game := (public.create_student_room(quiz,'classic')->>'room_id')::uuid;
  perform public.advance_room_state(game,'start',0);
  reset role;
  update public.game_rooms set question_started_at=now()-interval '11 seconds' where id=game;
  set local role authenticated;
  assert public.tick_student_room(game);
  reset role;
  update public.game_rooms set student_phase_started_at=now()-interval '6 seconds' where id=game;
  set local role authenticated;
  assert public.tick_student_room(game);
  assert (select xp_awarded=0 from public.room_players where room_id=game);
  game := (public.create_student_room(quiz,'gold_quest')->>'room_id')::uuid;
  reset role;
  update public.game_rooms set created_at=now()-interval '31 minutes' where id=game;
  set local role authenticated;
  assert not exists (select from public.get_grade_student_rooms() c where c->>'room_id'=game::text);
  card := public.create_student_room(quiz,'gold_quest');
  assert (select status='finished' from public.game_rooms where id=game);
  game := (card->>'room_id')::uuid;
  perform set_config('request.jwt.claim.sub',peer::text,true);
  perform public.join_game_room(card->>'pin_code');
  perform set_config('request.jwt.claim.sub',host::text,true);
  perform public.start_gold_quest(game);
  perform pg_temp.room_denied('select public.finish_gold_quest($1,true)','not_host',game);
  attempt := public.get_next_gold_question(game);
  assert attempt::text !~ 'correct_index';
  reset role;
  insert into public.room_events(id,room_id,kind,actor_player_id,actor_nickname,target_player_id,target_nickname,gold_delta)
    values(gen_random_uuid(),game,'steal',host,'별연구원',peer,'달연구원',10);
  update public.game_rooms set ends_at=now()-interval '1 second' where id=game;
  set local role authenticated;
  assert (select actor_nickname='별OO원' and target_nickname='달OO원' from public.room_events where room_id=game);
  assert public.tick_student_room(game);
  reset role;
  assert (select count(*)=2 from public.room_players where room_id=game and xp_awarded>0);

  set local role authenticated;
  card := public.create_student_room(quiz,'battle_royale',4,300,true,15,3);
  game := (card->>'room_id')::uuid;
  perform pg_temp.room_denied('select public.start_battle_royale_room($1)','not_enough_players',game);
  perform set_config('request.jwt.claim.sub',peer::text,true);
  perform public.join_game_room(card->>'pin_code');
  perform set_config('request.jwt.claim.sub',host::text,true);
  perform public.start_battle_royale_room(game);
  for n in 1..3 loop
    assert not public.tick_student_room(game);
    perform pg_temp.room_denied('select public.begin_battle_question($1)','invalid_transition',game);
    reset role;
    update public.game_rooms set student_phase_started_at=now()-interval '4 seconds' where id=game;
    set local role authenticated;
    assert public.tick_student_room(game);
    attempt := public.get_my_battle_state(game);
    assert attempt::text !~ '달연구원|correct_index|student_code';
    match_id := (attempt#>>'{match,id}')::uuid;
    perform public.submit_battle_answer(game,match_id,0);
    perform set_config('request.jwt.claim.sub',peer::text,true);
    perform public.submit_battle_answer(game,match_id,1);
    perform set_config('request.jwt.claim.sub',host::text,true);
    assert public.tick_student_room(game);
    if n < 3 then
      assert not public.tick_student_room(game);
      reset role;
      update public.game_rooms set student_phase_started_at=now()-interval '5 seconds' where id=game;
      set local role authenticated;
      assert public.tick_student_room(game);
    end if;
  end loop;
  assert (select status='finished' from public.game_rooms where id=game);
  assert (select xp_awarded=195 and final_rank=1 from public.room_players where room_id=game and player_id=host);
  game := (public.create_student_room(quiz,'classic')->>'room_id')::uuid;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.close_student_room(game);
  reset role;
  assert (select student_cancelled and status='finished' from public.game_rooms where id=game);
  assert (select xp_awarded=0 from public.room_players where room_id=game);
end;
$test$;

select 'Student room checks passed' as result;
rollback;

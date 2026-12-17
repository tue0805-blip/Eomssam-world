-- Run after 005 in a disposable test project. No real accounts are required.
begin;
set local plpgsql.check_asserts = on;

create function pg_temp.profile_denied(statement text, reason text)
returns void language plpgsql as $$
begin
  execute statement;
  assert false, 'Unexpected success ' || statement;
exception when raise_exception then
  assert sqlerrm = reason, format('Expected %s but got %s', reason, sqlerrm);
end;
$$;

do $test$
declare
  teacher uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  students uuid[] := array(select gen_random_uuid() from generate_series(1,8));
  me uuid := students[1];
  code text;
  quiz uuid;
  classic uuid;
  treasure uuid;
  questions uuid[];
  classic_pin text;
  gold_pin text;
  result jsonb;
  rows_json jsonb;
  expected int[] := array[225,165,120,85,85,65];
  extra uuid;
begin
  assert not has_function_privilege('anon','public.update_my_avatar(text)','execute');
  assert not has_function_privilege('anon','public.get_my_explorer_profile()','execute');
  assert not has_any_column_privilege('authenticated','public.profiles','update');
  assert not has_any_column_privilege('authenticated','public.room_players','update');
  insert into auth.users(id,email,raw_app_meta_data,is_anonymous) values
    (teacher,teacher::text || '@test.invalid','{"staff_account":true}',false), (guest,null,'{}',true);
  update public.profiles set role = 'teacher', approval_status = 'approved' where id = teacher;
  for i in 1..8 loop
    code := '995970' || i;
    insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
      (students[i],code || '@student.eomssam.local',jsonb_build_object('student_code',code,
        'display_name','탐험가' || i,'class_name','5학년 97반',
        'privacy_agreed',true,'privacy_consent_version','v1'),false);
  end loop;

  set local role authenticated;
  foreach extra in array array[teacher,guest,me] loop
    perform set_config('request.jwt.claim.sub',extra::text,true);
    code := case when extra=me then 'student_not_approved' else 'student_required' end;
    perform pg_temp.profile_denied('select public.get_my_explorer_profile()',code);
    perform pg_temp.profile_denied('select public.update_my_avatar(''robot'')',code);
  end loop;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  assert public.bulk_approve_students(students) = 8;
  quiz := public.save_quiz(null,'탐험 테스트','[
    {"prompt":"첫 문제","options":["가","나"],"correct_index":0,"time_limit_seconds":60,"base_points":100},
    {"prompt":"둘째 문제","options":["가","나"],"correct_index":0,"time_limit_seconds":60,"base_points":100}]');
  select array_agg(id order by position) into questions from public.questions where quiz_set_id=quiz;
  classic_pin := public.create_game_room(quiz);
  gold_pin := public.create_gold_room(quiz,300,true);

  reset role;
  update public.profiles set must_change_password=true where id=me;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',me::text,true);
  perform pg_temp.profile_denied('select public.get_my_explorer_profile()','password_change_required');
  perform pg_temp.profile_denied('select public.update_my_avatar(''slime'')','password_change_required');
  reset role;
  update public.profiles set must_change_password=false, total_xp=599 where id=me;
  set local role authenticated;
  result := public.get_my_explorer_profile();
  assert result @> '{"student_code":"9959701","avatar_id":"alchemist","games_played":0}'::jsonb;
  assert result->'recent_history' = '[]'::jsonb;
  perform pg_temp.profile_denied('select public.update_my_avatar(''fake'')','invalid_avatar');
  perform pg_temp.profile_denied('select public.update_my_avatar(''tesla_mage'')','avatar_locked');
  reset role;
  update public.profiles set total_xp=600 where id=me;
  set local role authenticated;
  perform public.update_my_avatar('tesla_mage');
  reset role;
  update public.profiles set total_xp=2399 where id=me;
  set local role authenticated;
  perform pg_temp.profile_denied('select public.update_my_avatar(''cosmic_dragon'')','avatar_locked');
  reset role;
  update public.profiles set total_xp=2400 where id=me;
  set local role authenticated;
  perform public.update_my_avatar('cosmic_dragon');
  classic := public.join_room(classic_pin,'');
  treasure := public.join_room(gold_pin,'');
  assert (select count(*)=2 from public.room_players where player_id=me and avatar_id='cosmic_dragon');
  perform public.update_my_avatar('astronaut');
  assert (select count(*)=2 from public.room_players where player_id=me and avatar_id='astronaut');

  perform set_config('request.jwt.claim.sub',guest::text,true);
  perform public.join_room(classic_pin,'슬라임');
  assert (select avatar_id='slime' from public.room_players where player_id=guest and room_id=classic);
  for i in 2..8 loop
    perform set_config('request.jwt.claim.sub',students[i]::text,true);
    perform public.join_room(gold_pin,'');
  end loop;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.kick_player(treasure,students[8]);
  perform public.advance_room_state(classic,'start',0);
  perform public.start_gold_quest(treasure);
  perform set_config('request.jwt.claim.sub',me::text,true);
  perform public.update_my_avatar('robot');
  perform public.submit_answer(classic,questions[1],0);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.advance_room_state(classic,'reveal',0);
  perform public.advance_room_state(classic,'next',0);
  perform set_config('request.jwt.claim.sub',me::text,true);
  perform public.submit_answer(classic,questions[2],1);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.advance_room_state(classic,'reveal',1);
  perform public.advance_room_state(classic,'finish',1);
  perform public.review_student_signup(students[7],'rejected','확인 필요');
  perform set_config('request.jwt.claim.sub',students[7]::text,true);
  perform pg_temp.profile_denied('select public.get_my_explorer_profile()','student_not_approved');
  perform set_config('request.jwt.claim.sub',me::text,true);
  assert (public.get_player_summary(classic)->>'rank')::int=1;
  perform public.update_my_avatar('cat_scientist');
  reset role;
  assert (select final_rank=1 and xp_awarded=165 and correct_count=1 and wrong_count=1 and avatar_id='robot'
          from public.room_players where room_id=classic and player_id=me);
  assert (select final_rank=2 and xp_awarded is null from public.room_players where player_id=guest);
  assert (select games_played=0 and total_xp=0 from public.profiles where id=guest);

  -- Deliberately tie first by gold, then by correct count, and invert classic scores.
  for i in 1..7 loop
    update public.room_players set gold=(array[900,900,800,500,500,100,0])[i], score=i*1000,
      correct_count=(array[5,3,2,1,1,1,0])[i],wrong_count=2
      where room_id=treasure and player_id=students[i];
  end loop;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.finish_gold_quest(treasure,true);
  perform public.finish_gold_quest(treasure,true);
  rows_json := public.get_room_report(treasure)->'players';
  assert jsonb_array_length(rows_json)=7 and rows_json->0->>'avatar_id'='cat_scientist';
  assert (rows_json->3->>'player_id')::uuid=least(students[4],students[5]);
  reset role;
  update public.game_rooms set status='finished' where id in (classic,treasure);
  assert (select array_agg(xp_awarded order by final_rank)=expected
          from public.room_players where room_id=treasure and final_rank<=6);
  assert (select final_rank=7 and xp_awarded is null from public.room_players where player_id=students[7]);
  assert (select final_rank is null and xp_awarded is null from public.room_players where player_id=students[8]);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',me::text,true);
  result := public.get_my_explorer_profile();
  assert result @> '{"total_xp":2790,"games_played":2,"total_correct":6,"total_answered":9}'::jsonb;
  rows_json := result->'recent_history';
  assert jsonb_array_length(rows_json)=2;
  assert rows_json->0 @> '{"game_mode":"gold_quest","final_rank":1,"score":900,"total_players":7,"xp_awarded":225}'::jsonb;
  assert rows_json->1 @> '{"game_mode":"classic","correct_count":1,"wrong_count":1,"total_players":2,"xp_awarded":165}'::jsonb;
  assert (rows_json->1->>'finished_at') is not null;

  -- The log is bounded independently from the cumulative counters.
  for i in 1..14 loop
    perform set_config('request.jwt.claim.sub',teacher::text,true);
    classic_pin := public.create_game_room(quiz);
    perform set_config('request.jwt.claim.sub',me::text,true);
    extra := public.join_room(classic_pin,'');
    perform set_config('request.jwt.claim.sub',teacher::text,true);
    perform public.advance_room_state(extra,'start',0);
    perform public.advance_room_state(extra,'reveal',0);
    perform public.advance_room_state(extra,'finish',0);
  end loop;
  perform set_config('request.jwt.claim.sub',me::text,true);
  result := public.get_my_explorer_profile();
  assert result->>'games_played'='16' and jsonb_array_length(result->'recent_history')=15;
  assert result->'recent_history'->0->>'room_id'=extra::text;
  assert result->'recent_history'->14->>'room_id'=treasure::text;
  reset role;
end;
$test$;
select 'Explorer profile SQL checks passed' as result;
rollback;

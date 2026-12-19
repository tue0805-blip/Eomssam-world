-- Run as postgres against a test project after 013. No fixture survives the transaction.
begin;
set local plpgsql.check_asserts = on;

create function pg_temp.solo_denied(statement text, expected text, a uuid default null, b uuid default null)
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
  learner uuid := gen_random_uuid();
  peer uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  quiz uuid;
  short_quiz uuid;
  edited uuid;
  sid uuid;
  source uuid;
  item jsonb;
  data jsonb;
  questions jsonb;
  midnight timestamptz := date_trunc('day',now(),'Asia/Seoul');
begin
  assert not has_table_privilege('authenticated','public.solo_sessions','SELECT,INSERT,UPDATE,DELETE');
  assert not has_table_privilege('authenticated','public.solo_answers','SELECT,INSERT,UPDATE,DELETE');
  assert not has_function_privilege('authenticated','quiz_private.settle_solo(public.solo_sessions,boolean)','EXECUTE');
  assert not has_function_privilege('anon','public.get_solo_catalog()','EXECUTE');
  assert not has_column_privilege('authenticated','public.platform_settings','solo_daily_xp_cap','UPDATE');

  insert into auth.users(id,email,raw_app_meta_data,is_anonymous)
    values(teacher,teacher::text||'@test.invalid','{"staff_account":true}',false);
  update public.profiles set role='teacher' where id=teacher;
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (guest,null,'{}',true),
    (learner,'9959701@student.eomssam.local','{"student_code":"9959701","display_name":"솔로연구원",
      "class_name":"5학년 97반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (peer,'9959702@student.eomssam.local','{"student_code":"9959702","display_name":"친구연구원",
      "class_name":"5학년 97반","privacy_agreed":true,"privacy_consent_version":"v1"}',false);
  select jsonb_agg(jsonb_build_object('prompt','달의 위상 '||n,'options',array['해','달'],
    'correct_index',1,'time_limit_seconds',30,'base_points',1000)) into questions from generate_series(1,5) as n;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',guest::text,true);
  perform pg_temp.solo_denied('select public.get_solo_catalog()','student_required');
  perform set_config('request.jwt.claim.sub',learner::text,true);
  perform pg_temp.solo_denied('select public.get_solo_catalog()','student_not_approved');
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.bulk_approve_students(array[learner,peer]);
  quiz := public.save_quiz(null,'다섯 문항',questions);
  short_quiz := public.save_quiz(null,'한 문항',jsonb_build_array(questions->0));
  perform public.toggle_quiz_student_playable(short_quiz,false);
  perform pg_temp.solo_denied('select public.update_solo_mode_settings(true,49)','invalid_solo_settings');
  perform public.update_solo_mode_settings(false,150);
  assert public.get_solo_catalog()->'quizzes' @> jsonb_build_array(jsonb_build_object('id',short_quiz));
  data := public.start_solo_session(short_quiz,'study');
  sid := (data#>>'{session_state,session_id}')::uuid;
  assert data::text not like '%correct_index%';
  assert public.submit_solo_answer(sid,1)#>>'{summary,xp_awarded}'='0';

  perform set_config('request.jwt.claim.sub',learner::text,true);
  assert not exists(select from public.questions where quiz_set_id=quiz);
  perform pg_temp.solo_denied('select public.update_solo_mode_settings(true,150)','teacher_required');
  perform pg_temp.solo_denied('select public.start_solo_session($1,''study'')','solo_disabled',quiz);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.update_solo_mode_settings(true,150);
  perform set_config('request.jwt.claim.sub',learner::text,true);
  assert not public.get_solo_catalog()->'quizzes' @> jsonb_build_array(jsonb_build_object('id',short_quiz));
  perform pg_temp.solo_denied('select public.start_solo_session($1,''study'')','solo_quiz_unavailable',short_quiz);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.toggle_quiz_student_playable(short_quiz,true);
  perform set_config('request.jwt.claim.sub',learner::text,true);

  data := public.start_solo_session(short_quiz,'survival',false);
  source := (data#>>'{session_state,session_id}')::uuid;
  assert data#>>'{session_state,shuffle_choices}'='false' and data#>>'{session_state,hp}'='3';
  assert data#>'{question,options}'='["해","달"]'::jsonb;
  assert data::text not like '%correct_index%' and data::text not like '%question_queue%';
  assert public.get_solo_session_state(source)=data;
  perform pg_temp.solo_denied('select public.submit_solo_answer($1,2,0)','invalid_option',source);
  perform pg_temp.solo_denied('select public.start_solo_session($1,''review_wrong'',true,$2)',
    'solo_invalid_source',short_quiz,source);
  perform set_config('request.jwt.claim.sub',peer::text,true);
  perform pg_temp.solo_denied('select public.get_solo_session_state($1)','solo_not_found',source);
  perform pg_temp.solo_denied('select public.submit_solo_answer($1,0)','solo_not_found',source);
  perform pg_temp.solo_denied('select public.finish_solo_session_early($1)','solo_not_found',source);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.update_solo_mode_settings(false,150);
  perform set_config('request.jwt.claim.sub',learner::text,true);
  perform pg_temp.solo_denied('select public.get_solo_session_state($1)','solo_disabled',source);
  perform pg_temp.solo_denied('select public.submit_solo_answer($1,1)','solo_disabled',source);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.update_solo_mode_settings(true,150);
  perform public.toggle_quiz_student_playable(short_quiz,false);
  perform set_config('request.jwt.claim.sub',learner::text,true);
  perform pg_temp.solo_denied('select public.get_solo_session_state($1)','solo_quiz_unavailable',source);
  perform pg_temp.solo_denied('select public.submit_solo_answer($1,1)','solo_quiz_unavailable',source);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.toggle_quiz_student_playable(short_quiz,true);
  perform set_config('request.jwt.claim.sub',learner::text,true);
  reset role;
  update public.profiles set must_change_password=true where id=learner;
  set local role authenticated;
  perform pg_temp.solo_denied('select public.submit_solo_answer($1,0)','password_change_required',source);
  reset role;
  update public.profiles set must_change_password=false where id=learner;
  set local role authenticated;

  -- One-question survival forces a new cycle on every non-final answer.
  for i in 0..2 loop
    data := public.submit_solo_answer(source,1,i);
    assert data->>'correct_index'='1' and data->>'is_correct'='true';
    assert (data->>'earned_points')::int=120+i*20;
    assert (data-'correct_index')::text not like '%correct_index%' and data#>>'{next_question,id}' is not null;
    perform pg_temp.solo_denied('select public.submit_solo_answer($1,1,0)','solo_stale_step',source);
  end loop;
  assert data#>>'{session_state,wave}'='2' and data#>>'{session_state,score}'='420';
  for i in 3..5 loop
    data := public.submit_solo_answer(source,0,i);
    assert (data#>>'{session_state,hp}')::int=5-i and data#>>'{session_state,current_streak}'='0';
  end loop;
  assert data#>>'{summary,xp_awarded}'='24' and data#>>'{summary,wrong_question_count}'='1';
  assert data#>>'{summary,wrong_items,0,selected_text}'='해' and data#>>'{summary,wrong_items,0,correct_text}'='달';
  assert data->'next_question'='null'::jsonb;
  assert public.finish_solo_session_early(source)->'summary'=data->'summary';
  assert public.get_solo_session_state(source)::text not like '%correct_index%';
  perform pg_temp.solo_denied('select public.submit_solo_answer($1,1)','solo_stale_step',source);
  perform set_config('request.jwt.claim.sub',peer::text,true);
  perform pg_temp.solo_denied('select public.start_solo_session($1,''review_wrong'',true,$2)',
    'solo_invalid_source',short_quiz,source);
  perform set_config('request.jwt.claim.sub',learner::text,true);
  perform pg_temp.solo_denied('select public.start_solo_session($1,''review_wrong'',true,$2)',
    'solo_invalid_source',quiz,source);
  data := public.start_solo_session(short_quiz,'review_wrong',true,source);
  assert data#>>'{session_state,total_questions}'='1';
  sid := (data#>>'{session_state,session_id}')::uuid;
  assert public.submit_solo_answer(sid,1)#>>'{summary,xp_awarded}'='0';
  perform pg_temp.solo_denied('select public.start_solo_session($1,''review_wrong'',true,$2)',
    'solo_no_mistakes',short_quiz,sid);

  for n in 2..3 loop
    data := public.start_solo_session(quiz,'study');
    sid := (data#>>'{session_state,session_id}')::uuid;
    for i in 1..n loop perform public.submit_solo_answer(sid,1); end loop;
    data := public.finish_solo_session_early(sid);
    assert data#>>'{summary,ended_early}'='true';
    assert (data#>>'{summary,xp_awarded}')::int=(case n when 2 then 0 else 24 end);
  end loop;
  for n in 1..3 loop
    data := public.start_solo_session(quiz,'study');
    sid := (data#>>'{session_state,session_id}')::uuid;
    for i in 1..5 loop data := public.submit_solo_answer(sid,1); end loop;
    assert (data#>>'{summary,xp_awarded}')::int=(case n when 1 then 60 when 2 then 42 else 0 end);
    assert (data#>>'{summary,daily_cap_reached}')::boolean=(n>1);
    assert (data#>>'{summary,is_record}')::boolean=(n=1);
  end loop;
  data := public.get_solo_catalog();
  assert data->>'today_solo_xp'='150' and data->>'total_xp'='150' and data->>'remaining_daily_xp'='0';
  select value into strict item from jsonb_array_elements(data->'quizzes') where value->>'id'=quiz::text;
  assert (item->>'best_study_accuracy')::numeric=100 and item->>'play_count'='5';
  select value into strict item from jsonb_array_elements(data->'quizzes') where value->>'id'=short_quiz::text;
  assert item->>'best_survival_score'='420' and item->>'best_survival_streak'='3';

  reset role;
  update public.solo_sessions set finished_at=midnight - interval '1 microsecond' where user_id=learner;
  update public.solo_sessions set finished_at=midnight where id=source;
  set local role authenticated;
  assert public.get_solo_catalog()->>'today_solo_xp'='24';
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.update_solo_mode_settings(true,0);
  perform set_config('request.jwt.claim.sub',learner::text,true);
  for n in 1..4 loop
    sid := (public.start_solo_session(short_quiz,'study')#>>'{session_state,session_id}')::uuid;
    assert public.submit_solo_answer(sid,1)#>>'{summary,xp_awarded}'='0';
  end loop;
  assert jsonb_array_length(public.get_solo_catalog()->'recent_runs')=10;
  assert public.get_solo_catalog()->>'total_xp'='150';

  -- Editing a solo-only set must not destroy a live step or its answer history.
  sid := (public.start_solo_session(short_quiz,'study')#>>'{session_state,session_id}')::uuid;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  edited := public.save_quiz(short_quiz,'새 버전',questions);
  assert edited<>short_quiz;
  perform set_config('request.jwt.claim.sub',learner::text,true);
  assert public.submit_solo_answer(sid,1)#>>'{summary,can_replay}'='false';
  assert public.get_solo_session_state(source)#>>'{summary,wrong_question_count}'='1';
  perform pg_temp.solo_denied('select public.start_solo_session($1,''study'')','solo_quiz_unavailable',short_quiz);
end;
$test$;
select 'Solo SQL checks passed' as result;
rollback;

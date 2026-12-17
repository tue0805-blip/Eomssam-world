-- Run only in a test project with all migrations applied. Fixtures roll back.
begin;
set local plpgsql.check_asserts = on;

do $test$
declare
  teacher uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  students uuid[] := array(select gen_random_uuid() from generate_series(1,12));
  codes text[] := array['9989101','9989102','9989103','9989104','9989105','9989106',
    '9989107','9989201','9889101','9989108','9989109','9989110'];
  labels text[] := array['홍길동','별빛','김바다','신과학','채연구','류탐험','오로라','다른반','작년반','대기중','거절됨','옛학생'];
  code text;
  board jsonb;
  cfg jsonb;
  person uuid;
  scope text;
begin
  assert (select count(*)=1 from public.platform_settings);
  assert exists (select from pg_publication_tables where pubname='supabase_realtime'
                 and schemaname='public' and tablename='platform_settings');
  assert not has_table_privilege('anon','public.platform_settings','select');
  assert not has_any_column_privilege('authenticated','public.platform_settings','update');
  assert not has_table_privilege('authenticated','public.platform_settings','insert,delete');
  assert not has_table_privilege('authenticated','quiz_private.hall_students','select');
  assert not has_function_privilege('anon','public.get_hall_of_fame(text,text,text)','execute');
  assert not has_function_privilege('anon',
    'public.update_hall_of_fame_settings(boolean,boolean,boolean,boolean,boolean,int)','execute');
  insert into auth.users(id,email,raw_app_meta_data,is_anonymous) values
    (teacher,teacher::text || '@test.invalid','{"staff_account":true}',false), (guest,null,'{}',true);
  update public.profiles set role='teacher', approval_status='approved' where id=teacher;
  for i in 1..12 loop
    code := codes[i];
    insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
      (students[i],code || '@student.eomssam.local',jsonb_build_object('student_code',code,
        'display_name',labels[i],'class_name','8학년 ' || substr(code,4,2) || '반',
        'privacy_agreed',true,'privacy_consent_version','v1'),false);
    update public.profiles set
      approval_status=case i when 10 then 'pending' when 11 then 'rejected' else 'approved' end,
      total_xp=(array[750,750,750,550,430,430,385,601,950,1000,1000,1000])[i],
      games_played=case when i=6 then 1 else 2 end,
      total_correct=case when i=3 then 1 else 2 end, total_answered=2,
      avatar_id=case when i=8 then 'robot' else 'astronaut' end,
      student_code=case when i=12 then null else code end
    where id=students[i];
  end loop;
  update public.platform_settings set hall_of_fame_enabled=false, show_class_ranking=true,
    show_grade_ranking=true, show_guild_ranking=true, mask_student_names=false, ranking_top_limit=15;
  set local role authenticated;
  foreach person in array array[guest, students[10],students[11]] loop
    perform set_config('request.jwt.claim.sub',person::text,true);
    begin
      perform public.get_hall_of_fame('grade');
      assert false, 'ineligible caller';
    exception when raise_exception then
      assert sqlerrm in ('student_not_approved','student_required');
    end;
  end loop;
  perform set_config('request.jwt.claim.sub',students[7]::text,true);
  assert (select count(*)=1 from public.profiles);
  assert (select not hall_of_fame_enabled from public.platform_settings);
  begin
    perform public.update_hall_of_fame_settings(true);
    assert false;
  exception when raise_exception then assert sqlerrm='teacher_required'; end;
  foreach scope in array array['class','grade','guild'] loop
    board := public.get_hall_of_fame(scope,'988','8학년 92반');
    assert board->>'locked'='true' and board - 'settings' - 'locked' = '{}'::jsonb;
  end loop;

  perform set_config('request.jwt.claim.sub',teacher::text,true);
  board := public.get_hall_of_fame('class','998','8학년 91반');
  assert board @> '{"is_teacher_preview":true,"locked":false,"my_standing":null,
    "available_grades":["998","988","8학년"],"available_classes":["8학년 91반","8학년 92반"]}'::jsonb;
  assert jsonb_array_length(board->'entries')=7;
  assert (select array_agg((e->>'rank')::int order by i)=array[1,1,2,3,4,5,6]
    from jsonb_array_elements(board->'entries') with ordinality as a(e,i));
  assert public.get_hall_of_fame('grade','988')->'entries'->0->>'display_name'='작년반';
  assert public.get_hall_of_fame('class','8학년','8학년 91반')->'entries'->0->>'display_name'='옛학생';
  begin
    perform public.update_hall_of_fame_settings(p_ranking_top_limit=>51);
    assert false;
  exception when raise_exception then assert sqlerrm='invalid_ranking_limit'; end;
  cfg := public.update_hall_of_fame_settings(true,true,false,true,true,5);
  assert cfg @> '{"ranking_top_limit":5,"mask_student_names":true,"hall_of_fame_enabled":true}'::jsonb;
  assert (select updated_by=teacher from public.platform_settings);
  assert public.get_hall_of_fame('grade','998')->>'locked'='false';
  perform set_config('request.jwt.claim.sub',students[7]::text,true);
  assert public.get_hall_of_fame('grade')->>'locked'='true';
  board := public.get_hall_of_fame('class','988','8학년 92반');
  assert not (board ?| array['available_grades','available_classes','grade_prefix']);
  assert jsonb_array_length(board->'entries')=5;
  assert board->'entries' @> '[{"display_name":"홍*동"},{"display_name":"별*"}]'::jsonb;
  assert board->'my_standing' @> '{"rank":6,"total_participants":7,"display_name":"오*라",
    "total_xp":385,"xp_to_next_rank":45,"avatar_id":"astronaut"}'::jsonb;
  assert board::text !~ 'student_code|@|9989101|홍길동|오로라|updated_by|player_id|total_correct|[0-9a-f]{8}-[0-9a-f]{4}-';
  board := public.get_hall_of_fame('guild','988','8학년 92반');
  assert jsonb_array_length(board->'entries')=2;
  assert board->'entries'->0 @> '{"rank":1,"member_count":1,"avg_xp":601,"top_avatar_id":"robot","is_my_class":false}'::jsonb;
  assert board->'entries'->1 @> '{"member_count":7,"avg_xp":578,"total_xp":4045,"is_my_class":true}'::jsonb;
  assert board::text !~ 'display_name|my_standing';

  perform set_config('request.jwt.claim.sub',teacher::text,true);
  cfg := public.update_hall_of_fame_settings(p_show_class_ranking=>false,p_show_grade_ranking=>true,p_show_guild_ranking=>false);
  assert cfg->>'mask_student_names'='true' and cfg->>'ranking_top_limit'='5';
  perform set_config('request.jwt.claim.sub',students[1]::text,true);
  assert public.get_hall_of_fame('class')->>'locked'='true';
  assert public.get_hall_of_fame('guild')->>'locked'='true';
  board := public.get_hall_of_fame('grade','988','8학년 92반');
  assert board->'my_standing' @> '{"rank":1,"total_participants":8,"xp_to_next_rank":0}'::jsonb;
  assert board->'entries' @> '[{"is_me":true,"display_name":"홍*동"}]'::jsonb;
  begin
    perform public.get_hall_of_fame('all');
    assert false;
  exception when raise_exception then assert sqlerrm='invalid_ranking_scope'; end;
  reset role;
  update public.profiles set must_change_password=true where id=students[1];
  set local role authenticated;
  begin
    perform public.get_hall_of_fame('grade');
    assert false;
  exception when raise_exception then assert sqlerrm='password_change_required'; end;
  reset role;
end;
$test$;
select 'Hall of fame SQL checks passed' as result;
rollback;

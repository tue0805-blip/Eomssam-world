-- Run on a test DB as postgres after 015. All fixtures and games are rolled back.
begin;
set local plpgsql.check_asserts = on;

create function pg_temp.omok_denied(statement text, expected text, room uuid default null, pin text default null)
returns void language plpgsql as $$
begin
  execute statement using room,pin;
  assert false, 'unexpected success: ' || statement;
exception when raise_exception then
  assert sqlerrm=expected, sqlerrm || ' instead of ' || expected;
end;
$$;

do $test$
declare
  teacher uuid := gen_random_uuid();
  host_id uuid := gen_random_uuid();
  rival uuid := gen_random_uuid();
  watcher uuid := gen_random_uuid();
  other_grade uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  match_id uuid;
  old_id uuid;
  pin text;
  data jsonb;
  cells jsonb;
  end_time timestamptz;
  mismatch constant text := '같은 학년 학생만 입장할 수 있는 방입니다.';
begin
  assert not has_table_privilege('authenticated','public.omok_rooms','INSERT,UPDATE,DELETE');
  assert not has_function_privilege('authenticated','quiz_private._settle_omok_room(uuid)','EXECUTE');
  assert not has_function_privilege('anon','public.get_omok_lobby()','EXECUTE');
  assert not has_column_privilege('authenticated','public.profiles','omok_wins','UPDATE');
  assert exists (select from pg_publication_tables where pubname='supabase_realtime' and tablename='omok_rooms');

  insert into auth.users(id,email,raw_app_meta_data,is_anonymous)
    values(teacher,teacher::text||'@test.invalid','{"staff_account":true}',false);
  update public.profiles set role='teacher' where id=teacher;
  insert into auth.users(id,raw_user_meta_data,is_anonymous) values(guest,'{}',true);
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous)
    select uid,code||'@student.eomssam.local',jsonb_build_object(
      'student_code',code,'display_name',label,'class_name',cls,
      'privacy_agreed',true,'privacy_consent_version','v1'),false
    from (values (host_id,'9959201','홍길동','5학년 92반'),(rival,'9959302','도전자','5학년 93반'),
      (watcher,'9959303','관찰자','5학년 93반'),(other_grade,'9949201','연구원','4학년 92반')) s(uid,code,label,cls);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',guest::text,true);
  perform pg_temp.omok_denied('select public.get_omok_lobby()','student_required');
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform pg_temp.omok_denied('select public.create_omok_room()','student_not_approved');
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.bulk_approve_students(array[host_id,rival,watcher,other_grade]);
  perform pg_temp.omok_denied('select public.update_omok_settings(true,19)',
    '오목 XP 한도는 0 또는 20~200 XP로 설정해 주세요.');
  perform public.update_omok_settings(true,60);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform pg_temp.omok_denied('select public.update_omok_settings(false,0)','teacher_required');
  data := public.create_omok_room('standard',30,false);
  match_id := (data->>'room_id')::uuid;
  pin := data->>'pin_code';
  assert pin ~ '^[0-9]{6}$';
  perform pg_temp.omok_denied('select public.create_omok_room()','이미 개설한 오목 방이 있습니다. 기존 방으로 돌아가 주세요.');
  perform pg_temp.omok_denied('select public.teacher_close_omok_room($1)','teacher_required',match_id);
  perform set_config('request.jwt.claim.sub',other_grade::text,true);
  assert not exists (select from public.omok_rooms where id=match_id);
  assert not (public.get_omok_lobby()->'rooms' @> jsonb_build_array(jsonb_build_object('room_id',match_id)));
  perform pg_temp.omok_denied('select public.get_omok_room($2)',mismatch,match_id,pin);
  perform pg_temp.omok_denied('select public.join_omok_room($2)',mismatch,match_id,pin);

  reset role;
  update public.profiles set must_change_password=true where id=rival;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',rival::text,true);
  assert not exists(select from public.omok_rooms where id=match_id);
  perform pg_temp.omok_denied('select public.join_omok_room($2)','password_change_required',match_id,pin);
  reset role;
  update public.profiles set must_change_password=false where id=rival;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',rival::text,true);
  data := public.get_omok_room(pin);
  assert jsonb_array_length(data->'board')=225 and data#>>'{black,display_name}'='홍길동';
  assert not (data::text like '%student_code%' or data::text like '%'||host_id::text||'%');
  perform public.join_omok_room(pin);
  perform public.join_omok_room(pin);
  assert not public.claim_omok_timeout(match_id);
  perform pg_temp.omok_denied('select public.place_omok_stone($1,0,0)','내 차례에만 착수할 수 있습니다.',match_id);
  perform set_config('request.jwt.claim.sub',watcher::text,true);
  assert exists(select from public.omok_rooms where id=match_id and status='playing');
  perform pg_temp.omok_denied('select public.join_omok_room($2)','이미 대국이 시작되었거나 종료된 방입니다.',match_id,pin);
  perform pg_temp.omok_denied('select public.claim_omok_timeout($1)','대국 참가자만 이용할 수 있습니다.',match_id);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform pg_temp.omok_denied('select public.resign_omok_room($1,true)','상대가 입장해 대국이 시작되었습니다.',match_id);
  perform pg_temp.omok_denied('select public.place_omok_stone($1,15,0)','오목판 안의 교차점을 선택해 주세요.',match_id);
  perform pg_temp.omok_denied('select public.place_omok_stone($1,1,1,2)','대국이 진행되었습니다. 다시 위치를 확인해 주세요.',match_id);

  -- Black completes five at move 9. Count the result, but award no XP.
  for i in 0..8 loop
    perform set_config('request.jwt.claim.sub',case when i%2=0 then host_id else rival end::text,true);
    if i=1 then
      perform pg_temp.omok_denied('select public.place_omok_stone($1,0,0)','이미 돌이 놓인 자리입니다.',match_id);
    end if;
    perform public.place_omok_stone(match_id,i/2,i%2,i);
  end loop;
  data := public.get_omok_room(pin);
  assert data->>'winner'='1' and data->>'my_xp'='0' and data->>'move_count'='9';
  assert public.get_omok_lobby()->>'omok_wins'='1';
  perform set_config('request.jwt.claim.sub',watcher::text,true);
  assert not exists(select from public.omok_rooms where id=match_id);
  perform pg_temp.omok_denied('select public.get_omok_room($2)','대국에 참가한 사람만 볼 수 있습니다.',match_id,pin);

  -- White completes five at move 10. A replay of settlement cannot pay twice.
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  data := public.create_omok_room('free',15,false);
  match_id := (data->>'room_id')::uuid;
  pin := data->>'pin_code';
  perform set_config('request.jwt.claim.sub',rival::text,true);
  perform public.join_omok_room(pin);
  for i in 0..9 loop
    perform set_config('request.jwt.claim.sub',case when i%2=0 then host_id else rival end::text,true);
    perform public.place_omok_stone(match_id,case when i%2=0 then i else i/2 end,i%2);
  end loop;
  data := public.get_omok_room(pin);
  assert data->>'winner'='2' and data->>'my_xp'='20' and data->>'move_count'='10';
  assert data->>'last_move_x'='4' and data->>'last_move_y'='1' and jsonb_array_length(data->'winning_line')=5;
  reset role;
  perform quiz_private._settle_omok_room(match_id);
  assert (select total_xp=20 and omok_wins=1 and omok_losses=1 from public.profiles where id=rival);
  assert (select total_xp=5 and omok_losses=1 from public.profiles where id=host_id);
  old_id := match_id;
-- A black overline is illegal even when the vertical line has exactly five.
  select jsonb_agg(case when (i/15=7 and i%15 between 3 and 8) or
    (i%15=7 and i/15 between 3 and 7) then 1 else 0 end order by i)
    into cells from generate_series(0,224) i;
  begin
    perform quiz_private.omok_line(cells,7,7,1,'standard');
    assert false, 'standard black overline accepted';
  exception when raise_exception then
    assert sqlerrm='표준 규칙에서는 흑돌 6목(장목)을 둘 수 없습니다.';
  end;
  assert jsonb_array_length(quiz_private.omok_line(cells,7,7,1,'free'))=5;
  assert quiz_private.omok_line(replace(cells::text,'1','2')::jsonb,8,7,2,'standard')
    @> '[{"x":8,"y":7}]';
  foreach cells in array array[
      (select jsonb_agg(case when i in (0,16,32,48,64) then 1 else 0 end order by i) from generate_series(0,224) i),
      (select jsonb_agg(case when i in (4,18,32,46,60) then 1 else 0 end order by i) from generate_series(0,224) i)
    ] loop
    assert jsonb_array_length(quiz_private.omok_line(cells,2,2,1,'standard'))=5;
  end loop;
  select jsonb_agg(case when i between 13 and 17 then 1 else 0 end order by i)
    into cells from generate_series(0,224) i;
  assert quiz_private.omok_line(cells,0,1,1,'standard') is null;

  -- Use a striped board with no runs of five to exercise a full-board draw.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.update_omok_settings(true,25);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  data := public.create_omok_room('standard',60,false);
  match_id := (data->>'room_id')::uuid;
  pin := data->>'pin_code';
  perform set_config('request.jwt.claim.sub',rival::text,true);
  perform public.join_omok_room(pin);
  reset role;
  update public.omok_rooms set board=(select jsonb_agg(case when i=0 then 0
    when (i%15+2*(i/15))%4<2 then 1 else 2 end order by i) from generate_series(0,224) i),
    move_count=224 where id=match_id;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform public.place_omok_stone(match_id,0,0);
  data := public.get_omok_room(pin);
  assert data->>'win_reason'='draw' and data->>'my_xp'='10';
  perform set_config('request.jwt.claim.sub',rival::text,true);
  assert public.get_omok_room(pin)->>'my_xp'='5';
  assert public.get_omok_lobby()->>'today_omok_xp'='25';
  reset role;
  update public.omok_rooms set finished_at=date_trunc('day',now(),'Asia/Seoul')-interval '1 microsecond'
    where id=old_id;
  set local role authenticated;
  assert public.get_omok_lobby()->>'today_omok_xp'='5';

  -- Locked games cannot be played. Unlock returns the duration of the pause.
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  data := public.create_omok_room('standard',15,false);
  match_id := (data->>'room_id')::uuid;
  pin := data->>'pin_code';
  perform set_config('request.jwt.claim.sub',rival::text,true);
  perform public.join_omok_room(pin);
  select turn_ends_at into end_time from public.omok_rooms where id=match_id;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.update_omok_settings(false,0);
  assert (select paused_at is not null from public.omok_rooms where id=match_id);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  assert public.get_omok_room(pin)='{"locked":true}'::jsonb;
  assert not exists(select from public.omok_rooms where id=match_id);
  perform pg_temp.omok_denied('select public.place_omok_stone($1,0,0)',
    '현재 선생님이 오목 아레나를 잠시 닫아 두었습니다.',match_id);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  data := public.create_omok_room();
  perform public.resign_omok_room((data->>'room_id')::uuid);
  perform public.update_omok_settings(true,0);
  assert (select paused_at is null and turn_ends_at>=end_time from public.omok_rooms where id=match_id);
  reset role;
  update public.omok_rooms set turn_ends_at=now()-interval '2 seconds',move_count=10 where id=match_id;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform public.place_omok_stone(match_id,0,0);
  assert public.claim_omok_timeout(match_id);
  data := public.get_omok_room(pin);
  assert data->>'win_reason'='timeout' and data->>'winner'='2' and data->>'my_xp'='0';
  assert data->>'move_count'='10' and data#>>'{board,0}'='0';

  data := public.create_omok_room();
  old_id := (data->>'room_id')::uuid;
  pin := data->>'pin_code';
  reset role;
  update public.omok_rooms set created_at=now()-interval '31 minutes' where id=old_id;
  set local role authenticated;
  perform pg_temp.omok_denied('select public.join_omok_room($2)','대기 시간이 지나 방이 만료되었습니다.',old_id,pin);
  data := public.create_omok_room();
  assert (select win_reason='closed' and black_xp_awarded=0 from public.omok_rooms where id=old_id);
  match_id := (data->>'room_id')::uuid;
  perform set_config('request.jwt.claim.sub',rival::text,true);
  perform public.join_omok_room(data->>'pin_code');
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.teacher_close_omok_room(match_id);
  assert (select win_reason='closed' and white_xp_awarded=0 and black_xp_awarded=0
    from public.omok_rooms where id=match_id);

  -- A real claim at the deadline may arrive from either screen. Nobody scores
  -- a win when the two players never made a move.
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  data := public.create_omok_room('standard',30,false);
  match_id := (data->>'room_id')::uuid;
  perform set_config('request.jwt.claim.sub',rival::text,true);
  perform public.join_omok_room(data->>'pin_code');
  reset role;
  update public.omok_rooms set turn_ends_at=now()-interval '2 seconds' where id=match_id;
  set local role authenticated;
  assert public.claim_omok_timeout(match_id);
  assert (select winner_user_id=rival and win_reason='timeout' and white_xp_awarded=0
    from public.omok_rooms where id=match_id);
  assert public.get_omok_lobby()->>'omok_wins'='2';
end;
$test$;
select 'Omok SQL checks passed' as result;
rollback;

-- Run as postgres in a disposable database after 016. No fixtures persist.
begin;
set local plpgsql.check_asserts = on;

do $test$
declare
  teacher uuid := gen_random_uuid();
  host uuid := gen_random_uuid();
  peer uuid := gen_random_uuid();
  third uuid := gen_random_uuid();
  quiz uuid;
  game uuid;
  card jsonb;
  attempt jsonb;
  offer uuid;
  opened jsonb;
  result jsonb;
  chest jsonb;
  draws jsonb;
  seen int[] := '{}';
  sample record;
begin
  assert not has_function_privilege('authenticated','quiz_private.gold_target_offer(quiz_private.gold_turns)','execute');
  assert not has_function_privilege('anon','public.resolve_chest_target(uuid,uuid,uuid)','execute');
  perform setseed(0.016);
  for i in 1..512 loop
    draws := quiz_private.draw_chests(true,true);
    assert jsonb_array_length(draws)=3 and draws @> '[{"kind":"gold"}]';
    for chest in select * from jsonb_array_elements(draws) loop
      if chest->>'kind' not in ('gold','swap','triple') then
        assert chest @> '{"kind":"steal_10","steal_percent":10,"label":"상대 골드 10% 뺏기"}'
            or chest @> '{"kind":"steal_20","steal_percent":20,"label":"상대 골드 20% 뺏기"}'
            or chest @> '{"kind":"steal_30","steal_percent":30,"label":"상대 골드 30% 강탈!"}';
        seen := array_append(seen,(chest->>'steal_percent')::int);
      end if;
    end loop;
    assert not exists (select from jsonb_array_elements(quiz_private.draw_chests(false,true)) c
      where c->>'kind' not in ('gold','triple'));
  end loop;
  assert seen @> array[10,20,30];

  insert into auth.users(id,email,raw_app_meta_data,is_anonymous)
    values(teacher,teacher::text||'@test.invalid','{"staff_account":true}',false);
  update public.profiles set role='teacher' where id=teacher;
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (host,'9959801@student.eomssam.local','{"student_code":"9959801","display_name":"홍길동",
      "class_name":"5학년 98반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (peer,'9959902@student.eomssam.local','{"student_code":"9959902","display_name":"김철수",
      "class_name":"5학년 99반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (third,'9959903@student.eomssam.local','{"student_code":"9959903","display_name":"윤지민",
      "class_name":"5학년 99반","privacy_agreed":true,"privacy_consent_version":"v1"}',false);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform public.bulk_approve_students(array[host,peer,third]);
  perform public.update_student_room_settings(true,false);
  quiz := public.save_quiz(null,'과학','[{"prompt":"물이 얼면?","options":["얼음","수증기"],
    "correct_index":0,"time_limit_seconds":10,"base_points":1000}]');
  perform set_config('request.jwt.claim.sub',host::text,true);
  card := public.create_student_room(quiz,'gold_quest');
  game := (card->>'room_id')::uuid;
  perform set_config('request.jwt.claim.sub',peer::text,true);
  perform public.join_game_room(card->>'pin_code');
  perform set_config('request.jwt.claim.sub',third::text,true);
  perform public.join_game_room(card->>'pin_code');
  perform set_config('request.jwt.claim.sub',host::text,true);
  perform public.start_gold_quest(game);

  -- Exercise both RPC signatures, including a legacy percentage without the
  -- metadata, half-up rounding, minimum 1G, a depleted target and the gold cap.
  for sample in select * from (values
    (20,1200,0,240),(30,1200,0,360),(10,15,0,2),(30,1,0,1),
    (25,26,0,7),(20,0,0,0),(20,1200,999999998,1)
  ) as s(pct,balance,initial,expected) loop
    attempt := public.get_next_gold_question(game);
    assert not (attempt ? 'correct_index');
    result := public.submit_gold_answer(game,(attempt->>'attempt_id')::uuid,0);
    offer := (result->>'offer_id')::uuid;
    assert offer is not null and not (result ? 'chests');
    reset role;
    update public.room_players set gold=case player_id when host then sample.initial
      when peer then sample.balance else 1 end where room_id=game;
    chest := jsonb_build_object('kind','steal_'||sample.pct);
    if sample.pct<>25 then chest := chest || jsonb_build_object('steal_percent',sample.pct); end if;
    update quiz_private.gold_turns set chests=jsonb_set(chests,'{0}',chest) where offer_id=offer;
    set local role authenticated;
    opened := public.open_gold_chest(offer,0);
    assert opened->>'status'='awaiting_target' and (opened->>'steal_percent')::int=sample.pct;
    assert (opened->>'target_expires_at')::timestamptz=now()+interval '15 seconds';
    assert jsonb_array_length(opened->'targets')=2 and opened->'targets' @>
      jsonb_build_array(jsonb_build_object('id',peer,'nickname','김철수','score',sample.balance,'avatar_id','alchemist'));
    assert (opened#>>'{targets,0,score}')::int >= (opened#>>'{targets,1,score}')::int;
    assert not (opened::text like '%student_code%');
    assert (public.get_next_gold_question(game)-'server_time')=(opened-'server_time');
    result := public.resolve_chest_target(offer,peer);
    assert result @> jsonb_build_object('steal_percent',sample.pct,'stolen_amount',sample.expected,
      'gold_delta',sample.expected,'target_nickname','김철수','actor_new_score',sample.initial+sample.expected,
      'target_new_score',sample.balance-sample.expected);
    assert exists (select from public.room_events where id=offer and kind='steal' and actor_nickname='홍길동'
      and target_nickname='김철수' and gold_delta=sample.expected and steal_percent=sample.pct
      and position(format('홍길동님이 김철수님의 골드 %s%% (%sG)',sample.pct,sample.expected) in message)>0
      and (sample.pct<>30 or message like '대박! %강탈했습니다!'));
    begin
      perform public.resolve_chest_target(game,offer,peer);
      assert false,'duplicate transfer succeeded';
    exception when raise_exception then assert sqlerrm='stale_offer';
    end;
  end loop;
-- All other balances at zero at open or on resume. Expiration takes
  -- precedence over conversion, including when the open request is replayed.
  for i in 1..4 loop
    attempt := public.get_next_gold_question(game);
    offer := (public.submit_gold_answer(game,(attempt->>'attempt_id')::uuid,0)->>'offer_id')::uuid;
    reset role;
    update public.room_players set gold=case when i>1 and player_id=peer then 100 else 0 end
      where room_id=game;
    update quiz_private.gold_turns set chests=jsonb_set(chests,'{0}','{"kind":"steal_20","steal_percent":20}')
      where offer_id=offer;
    set local role authenticated;
    opened := public.open_gold_chest(game,offer,0);
    if i>1 then
      assert opened->>'state'='pick_target';
      reset role;
      update public.room_players set gold=0 where room_id=game;
      if i>=3 then
        update public.gold_chest_offers set target_expires_at=now()-interval '2 seconds' where offer_id=offer;
      end if;
      set local role authenticated;
      if i=4 then
        assert public.open_gold_chest(game,offer,0)->>'status'='awaiting_target';
        assert public.resolve_chest_target(game,offer,peer) @> '{"timed_out":true}';
      end if;
      opened := public.get_next_gold_question(game);
    end if;
    if i<=2 then
      assert opened @> '{"state":"resolved","gold_delta":50,"chests":[{"fallback":true,"kind":"gold","amount":50}]}';
      assert public.get_next_gold_question(game)->>'state'='question';
      assert (select gold=50 from public.room_players where room_id=game and player_id=host);
      assert (select count(*)=1 from public.room_events where id=offer and kind='gold' and gold_delta=50);
    else
      assert opened->>'state'='question';
      assert not exists (select from public.room_events where id=offer);
      reset role;
      assert (select timed_out and status='resolved' from public.gold_chest_offers where offer_id=offer);
      set local role authenticated;
    end if;
  end loop;
end;
$test$;
select 'Gold percentage checks passed' as result;
rollback;

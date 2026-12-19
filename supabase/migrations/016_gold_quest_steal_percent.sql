-- Gold Quest balances live in room_players.gold. "score" in the target
-- projection is an alias, not the unrelated classic quiz score.
begin;

alter table public.room_events add column if not exists steal_percent int
  check (steal_percent between 1 and 100);

-- Some installations still have 012's masking trigger. Leave it in place for
-- other modes and legacy events. Only named in-game messages are exempt.
do $migration$
begin
  if exists (select from pg_trigger where tgrelid='public.room_events'::regclass
      and tgname='mask_student_room_event' and not tgisinternal) then
    create or replace trigger mask_student_room_event before insert on public.room_events
      for each row when (new.actor_player_id is not null and
        (new.message is null or new.kind not in ('gold','triple','steal','swap')))
      execute function quiz_private.mask_student_room_event();
  end if;
end;
$migration$;

-- Older offers may only have a kind such as steal_25. A plain "steal"
-- with no percent keeps the fixed amount committed before this migration.
create or replace function quiz_private.gold_steal_percent(reward jsonb)
returns int language sql immutable set search_path = ''
as $$
  select case
    when reward->>'steal_percent' ~ '^([1-9][0-9]?|100)$' then (reward->>'steal_percent')::int
    when reward->>'kind' ~ '^steal_([1-9][0-9]?|100)$' then split_part(reward->>'kind','_',2)::int
  end;
$$;

-- One guaranteed gold chest. The other two retain the original 20% steal,
-- 15% swap and 15% triple slots. Steals are split 60 / 30 / 10.
create or replace function quiz_private.draw_chests(p_multiplayer boolean, p_has_gold boolean)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  chests jsonb := '[]';
  guaranteed int := floor(random()*3);
  roll float;
  pct int;
  reward jsonb;
begin
  for i in 0..2 loop
    roll := random();
    if i<>guaranteed and p_multiplayer and roll<0.20 then
      pct := case when roll<0.12 then 10 when roll<0.18 then 20 else 30 end;
      reward := jsonb_build_object('kind','steal_'||pct,'steal_percent',pct,'amount',0,
        'label',case pct when 10 then '상대 골드 10% 뺏기' when 20 then '상대 골드 20% 뺏기'
          else '상대 골드 30% 강탈!' end);
    elsif i<>guaranteed and p_multiplayer and roll<0.35 then
      reward := '{"kind":"swap","amount":0}';
    elsif i<>guaranteed and p_has_gold and roll>=0.35 and roll<0.50 then
      reward := '{"kind":"triple","amount":0}';
    else
      reward := jsonb_build_object('kind','gold','amount',50*(1+floor(random()*4)::int));
    end if;
    chests := chests || reward;
  end loop;
  return chests;
end;
$$;

create or replace function public.submit_gold_answer(p_room_id uuid, p_attempt_id uuid, p_selected_index int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_gold_player(p_room_id, false);
  q public.questions;
  v_correct boolean;
  v_offer uuid;
  v_has_gold boolean;
  v_multiplayer boolean;
begin
  select questions.* into q from quiz_private.gold_turns t
    join public.questions on questions.id = t.question_id and questions.quiz_set_id = r.quiz_set_id
    where t.room_id = r.id and t.player_id = auth.uid() and t.status = 'question'
      and t.attempt_id = p_attempt_id;
  if not found then raise exception 'stale_attempt'; end if;
  if p_selected_index is null or p_selected_index < 0 or p_selected_index >= cardinality(q.options) then
    raise exception 'invalid_option';
  end if;
  v_correct := p_selected_index = q.correct_index;
  update public.room_players set correct_count = correct_count + v_correct::int,
    wrong_count = wrong_count + (not v_correct)::int
    where room_id = r.id and player_id = auth.uid()
    returning gold > 0 into v_has_gold;
  if v_correct then
    v_offer := gen_random_uuid();
    v_multiplayer := r.allow_steal_swap and exists (select from public.room_players
      where room_id = r.id and player_id <> auth.uid() and kicked_at is null);
  end if;
  update quiz_private.gold_turns set status = case when v_correct then 'pending' else 'resolved' end,
    offer_id = v_offer, chests = case when v_correct then quiz_private.draw_chests(v_multiplayer, v_has_gold) end
    where room_id = r.id and player_id = auth.uid();
  return jsonb_build_object('is_correct', v_correct, 'offer_id', v_offer);
end;
$$;

-- The caller holds the room lock and, for transfers, both seats in UUID order.
-- Use the actual credit for the debit, event and receipt, including at the cap.
create or replace function quiz_private.pay_chest(t quiz_private.gold_turns, p_target uuid)
returns int language plpgsql security invoker set search_path = ''
as $$
declare
  reward jsonb := t.chests -> t.selected_index;
  effect text := reward->>'kind';
  pct int := quiz_private.gold_steal_percent(reward);
  balance_limit constant int := 999999999;
  actor public.room_players;
  target public.room_players;
  delta int;
  message_text text;
begin
  select * into strict actor from public.room_players
    where room_id=t.room_id and player_id=t.player_id and kicked_at is null;
  if effect in ('swap','steal') or pct is not null then
    select * into target from public.room_players
      where room_id=t.room_id and player_id=p_target and player_id<>actor.player_id and kicked_at is null;
    if not found then raise exception 'invalid_target'; end if;
    if effect='swap' then
      delta := target.gold-actor.gold;
      message_text := format('%s님이 %s님과 골드를 바꿨습니다!',actor.nickname,target.nickname);
    else
      effect := 'steal';
      delta := case
        when target.gold<=0 then 0
        when pct is not null then least(target.gold,greatest(1,round(target.gold::numeric*pct/100.0)::int))
        else least(target.gold,greatest(0,(reward->>'amount')::int))
      end;
      delta := least(delta,balance_limit-actor.gold);
      message_text := case
        when pct=30 then format('대박! %s님이 %s님의 골드 30%% (%sG)를 강탈했습니다!',
          actor.nickname,target.nickname,delta)
        when pct is not null then format('%s님이 %s님의 골드 %s%% (%sG)를 뺏었습니다!',
          actor.nickname,target.nickname,pct,delta)
        else format('%s님이 %s님의 골드 %sG를 뺏었습니다!',actor.nickname,target.nickname,delta)
      end;
    end if;
    update public.room_players set gold=gold-delta
      where room_id=t.room_id and player_id=target.player_id;
  elsif effect in ('gold','triple') then
    delta := least(balance_limit-actor.gold,
      case when effect='triple' then 2*actor.gold else (reward->>'amount')::int end);
    message_text := format('%s님 %s+%sG',actor.nickname,
      case when effect='triple' then '골드 3배! ' else '' end,delta);
  else
    raise exception 'invalid_option';
  end if;

  update public.room_players set gold=gold+delta
    where room_id=t.room_id and player_id=t.player_id;
  update quiz_private.gold_turns set status='resolved',selected_index=t.selected_index,chests=t.chests
    where room_id=t.room_id and player_id=t.player_id and offer_id=t.offer_id;
  if not found then raise exception 'stale_offer'; end if;
  insert into public.room_events (id,room_id,kind,actor_player_id,actor_nickname,
    target_player_id,target_nickname,gold_delta,steal_percent,message)
    values (t.offer_id,t.room_id,effect,t.player_id,actor.nickname,
      target.player_id,target.nickname,delta,pct,message_text);
  return delta;
end;
$$;

-- Both reveal and resume use the same projection. No other player's turn,
-- account metadata, or hidden rewards are sent to the client.
create or replace function quiz_private.gold_target_offer(t quiz_private.gold_turns)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  reward jsonb := t.chests -> t.selected_index;
  pct int := quiz_private.gold_steal_percent(reward);
  targets jsonb;
  has_gold boolean;
  deadline timestamptz;
  delta int := 0;
begin
  select target_expires_at into strict deadline from public.gold_chest_offers
    where offer_id=t.offer_id and player_id=t.player_id and status='awaiting_target';
  select coalesce(jsonb_agg(jsonb_build_object('id',p.player_id,'nickname',p.nickname,
    'avatar_id',p.avatar_id,'score',p.gold) order by p.gold desc,p.joined_at,p.player_id),'[]'::jsonb),
    coalesce(bool_or(p.gold>0),false)
    into targets,has_gold from public.room_players p
    where p.room_id=t.room_id and p.player_id<>t.player_id and p.kicked_at is null;

  -- Do not turn an expired offer into a reward by replaying the open request.
  if (deadline is null or deadline>now()) and
      (targets='[]'::jsonb or (reward->>'kind'<>'swap' and not has_gold)) then
    t.chests := jsonb_set(t.chests,array[t.selected_index::text],
      '{"kind":"gold","amount":50,"label":"기본 보너스 +50G","fallback":true}');
    delta := quiz_private.pay_chest(t,null);
    t.status := 'resolved';
    pct := null;
    deadline := null;
    targets := '[]';
  end if;
  return jsonb_build_object(
    'state',case when t.status='resolved' then 'resolved' else 'pick_target' end,
    'status',t.status,'offer_id',t.offer_id,'selected_index',t.selected_index,'chests',t.chests,
    'gold_delta',delta,'steal_percent',pct,'targets',targets,'server_time',now(),'target_expires_at',deadline);
end;
$$;

create or replace function public.get_next_gold_question(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_gold_player(p_room_id, true);
  t quiz_private.gold_turns;
  v_queue uuid[];
begin
  select * into t from quiz_private.gold_turns where room_id = r.id and player_id = auth.uid();
  if t.status='awaiting_target' and quiz_private.expire_target(r.id,t.offer_id) then
    t.status := 'resolved';
  end if;
  if r.status = 'finished' then return jsonb_build_object('state', 'finished'); end if;
  if t.status = 'pending' then
    return jsonb_build_object('state', 'choose_chest', 'status', t.status, 'offer_id', t.offer_id);
  elsif t.status = 'awaiting_target' then
    return quiz_private.gold_target_offer(t);
  end if;
  if t.status is distinct from 'question' then
    v_queue := t.queue;
    if coalesce(cardinality(v_queue), 0) = 0 then
      -- Shuffle one complete cycle at a time. Avoid repeats across cycle boundaries.
      select array_agg(id order by random()) into v_queue
        from public.questions where quiz_set_id = r.quiz_set_id;
      if v_queue is null then raise exception 'missing_question'; end if;
      if cardinality(v_queue) > 1 and v_queue[1] = t.question_id then
        v_queue := array_append(v_queue[2:], v_queue[1]);
      end if;
    end if;
    insert into quiz_private.gold_turns (room_id, player_id, question_id, queue)
    values (r.id, auth.uid(), v_queue[1], v_queue[2:])
    on conflict (room_id, player_id) do update set
      attempt_id = excluded.attempt_id, question_id = excluded.question_id, queue = excluded.queue,
      status = 'question', offer_id = null, selected_index = null, chests = null
    returning * into t;
  end if;
  return (select jsonb_build_object('state', 'question', 'attempt_id', t.attempt_id,
    'question_id', t.question_id, 'answered_count', (select correct_count + wrong_count from public.room_players
      where room_id=r.id and player_id=auth.uid()), 'prompt', prompt, 'options', options) from public.questions where id = t.question_id);
end;
$$;

create or replace function public.open_gold_chest(p_room_id uuid, p_offer_id uuid, p_chest_index int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_gold_player(p_room_id, false);
  t quiz_private.gold_turns;
  v_delta int := 0;
begin
  if p_chest_index is null or p_chest_index not between 0 and 2 then raise exception 'invalid_option'; end if;
  select * into t from quiz_private.gold_turns where room_id = r.id
    and player_id = auth.uid() and offer_id = p_offer_id and
      (status = 'pending' or (status = 'awaiting_target' and selected_index = p_chest_index));
  if not found then raise exception 'stale_offer'; end if;
  t.selected_index := p_chest_index;
  if t.chests -> p_chest_index ->> 'kind' in ('steal','swap')
      or quiz_private.gold_steal_percent(t.chests -> p_chest_index) is not null then
    if not r.allow_steal_swap then raise exception 'invalid_target'; end if;
    -- 009's sync_gold_offer trigger starts the timer exactly once.
    if t.status='pending' then
      update quiz_private.gold_turns set status='awaiting_target',selected_index=p_chest_index
        where room_id=r.id and player_id=auth.uid() and offer_id=p_offer_id returning * into t;
    end if;
    return quiz_private.gold_target_offer(t);
  end if;
  v_delta := quiz_private.pay_chest(t,null);
  return jsonb_build_object('offer_id',t.offer_id,'status','resolved','selected_index',t.selected_index,
    'chests',t.chests,'gold_delta',v_delta,'server_time',now(),'target_expires_at',null);
end;
$$;

create or replace function public.resolve_chest_target(p_room_id uuid, p_offer_id uuid, p_target_player_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms;
  t quiz_private.gold_turns;
  deadline timestamptz;
  delta int;
begin
  select target_expires_at into deadline from public.gold_chest_offers
    where room_id=p_room_id and offer_id=p_offer_id and player_id=auth.uid();
  -- An already expired offer can only be closed, even when capped by the
  -- room deadline. All actual payouts must pass the stricter live-room lock.
  r := quiz_private.lock_gold_player(p_room_id,coalesce(now() > deadline + interval '1 second', false));
  select * into t from quiz_private.gold_turns where room_id = r.id and player_id = auth.uid()
    and offer_id = p_offer_id and status = 'awaiting_target';
  if not found or not r.allow_steal_swap then raise exception 'stale_offer'; end if;
  select target_expires_at into strict deadline from public.gold_chest_offers
    where offer_id=p_offer_id and player_id=auth.uid() and status='awaiting_target';
  if deadline is not null and now() > deadline + interval '1 second' then
    perform quiz_private.expire_target(r.id, p_offer_id);
    return jsonb_build_object('timed_out', true, 'message','제한 시간이 초과되어 뺏기/바꾸기 기회를 놓쳤습니다.');
  end if;
  if r.status <> 'playing' then raise exception 'room_not_playing'; end if;

  if p_target_player_id is null or p_target_player_id=t.player_id then raise exception 'invalid_target'; end if;
  perform player_id from public.room_players
    where room_id=r.id and player_id in (t.player_id,p_target_player_id) and kicked_at is null
    order by player_id for update;
  delta := quiz_private.pay_chest(t,p_target_player_id);
  return (select jsonb_build_object('gold_delta',delta,'steal_percent',e.steal_percent,
      'stolen_amount',case when e.kind='steal' then delta end,
      'target_nickname',target.nickname,'actor_new_score',actor.gold,'target_new_score',target.gold)
    from public.room_events e
    join public.room_players actor on actor.room_id=e.room_id and actor.player_id=e.actor_player_id
    join public.room_players target on target.room_id=e.room_id and target.player_id=e.target_player_id
    where e.id=t.offer_id);
end;
$$;

-- The short 009 overloads still call the room-aware entry points above.
revoke all on function quiz_private.gold_steal_percent(jsonb),
  quiz_private.gold_target_offer(quiz_private.gold_turns),
  quiz_private.draw_chests(boolean,boolean), quiz_private.pay_chest(quiz_private.gold_turns,uuid)
  from public,anon,authenticated;

notify pgrst,'reload schema';
commit;

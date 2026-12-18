-- Run once AFTER 009_battle_arena.sql. No changes to previous migration files.
begin;

alter table public.game_rooms
  add column shuffle_choices boolean not null default true,
  add column steal_swap_timeout_sec int not null default 15
    check (steal_swap_timeout_sec = 0 or steal_swap_timeout_sec between 5 and 60);

-- Keep the original signatures for old clients. Each overload uses the original
-- teacher/quiz checks and commits the room and its settings together.
create function public.create_game_room(p_quiz_set_id uuid, p_shuffle_choices boolean)
returns text language plpgsql security definer set search_path = ''
as $$
declare room_pin text := public.create_game_room(p_quiz_set_id);
begin
  update public.game_rooms set shuffle_choices = p_shuffle_choices
    where pin = room_pin and host_id = auth.uid();
  return room_pin;
end;
$$;

create function public.create_gold_room(p_quiz_set_id uuid, p_duration_sec int, p_allow_steal_swap boolean,
  p_shuffle_choices boolean, p_steal_swap_timeout_sec int)
returns text language plpgsql security definer set search_path = ''
as $$
declare room_pin text := public.create_gold_room(p_quiz_set_id, p_duration_sec, p_allow_steal_swap);
begin
  update public.game_rooms set shuffle_choices = p_shuffle_choices,
    steal_swap_timeout_sec = p_steal_swap_timeout_sec where pin = room_pin and host_id = auth.uid();
  return room_pin;
end;
$$;

create function public.create_battle_royale_room(p_quiz_set_id uuid, p_starting_energy int, p_shuffle_choices boolean)
returns text language plpgsql security definer set search_path = ''
as $$
declare room_pin text := public.create_battle_royale_room(p_quiz_set_id, p_starting_energy);
begin
  update public.game_rooms set shuffle_choices = p_shuffle_choices
    where pin = room_pin and host_id = auth.uid();
  return room_pin;
end;
$$;

-- Only the host and only a resolved round can reveal the answer text. Use the
-- match's question, since cancelling a new matchup restores the previous round.
alter function public.get_battle_arena(uuid) set schema quiz_private;
create function public.get_battle_arena(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  arena jsonb := quiz_private.get_battle_arena(p_room_id);
  answer text;
begin
  if arena->>'battle_phase' in ('round_result','finished') then
    select q.options[q.correct_index + 1] into answer
      from public.battle_matches b join public.questions q on q.id = b.question_id
      where b.room_id = p_room_id and b.round_number = (arena->>'battle_round')::int
        and b.status = 'resolved' limit 1;
  end if;
  return arena || jsonb_build_object('correct_answer', answer);
end;
$$;

-- 004 stores only the current turn. Keep a per-offer deadline and receipt
-- when that turn is reused for the next question. Never expose hidden chests.
create table public.gold_chest_offers (
  offer_id uuid primary key,
  room_id uuid not null,
  player_id uuid not null,
  status text not null check (status in ('pending','awaiting_target','resolved')),
  target_expires_at timestamptz,
  timed_out boolean not null default false check (not timed_out or status = 'resolved'),
  foreign key (room_id,player_id) references public.room_players(room_id,player_id) on delete cascade
);
create index gold_offers_owner on public.gold_chest_offers(room_id,player_id);
alter table public.gold_chest_offers enable row level security;
revoke all on public.gold_chest_offers from public, anon, authenticated;

create function quiz_private.target_deadline(r public.game_rooms)
returns timestamptz language sql stable set search_path = ''
as $$
  select case when r.steal_swap_timeout_sec > 0 then
    least(coalesce(r.ends_at, now() + interval '1 hour'), now() + make_interval(secs => r.steal_swap_timeout_sec))
  end;
$$;

-- Lock current turns through backfill/trigger installation during a live upgrade.
lock table quiz_private.gold_turns in share row exclusive mode;
insert into public.gold_chest_offers (offer_id,room_id,player_id,status,target_expires_at)
select t.offer_id,t.room_id,t.player_id,t.status,
  case when t.status='awaiting_target' then quiz_private.target_deadline(r) end
  from quiz_private.gold_turns t join public.game_rooms r on r.id=t.room_id
  where t.offer_id is not null;

create function quiz_private.sync_gold_offer()
returns trigger language plpgsql set search_path = ''
as $$
declare deadline timestamptz;
begin
  if new.status = 'awaiting_target' then
    select quiz_private.target_deadline(r) into deadline from public.game_rooms r where r.id = new.room_id;
  end if;
  insert into public.gold_chest_offers as o (offer_id, room_id, player_id, status, target_expires_at)
    values (new.offer_id, new.room_id, new.player_id, new.status, deadline)
    on conflict (offer_id) do update set status = excluded.status,
      target_expires_at = case when o.status = 'pending' then excluded.target_expires_at else o.target_expires_at end;
  return new;
end;
$$;
create trigger sync_gold_offer after insert or update of status on quiz_private.gold_turns
  for each row when (new.offer_id is not null) execute function quiz_private.sync_gold_offer();

-- Call only after acquiring the room lock. Both state changes are atomic,
-- and neither pay_chest nor room_events is touched on a timeout.
create function quiz_private.expire_target(p_room_id uuid, p_offer_id uuid)
returns boolean language plpgsql set search_path = ''
as $$
begin
  update quiz_private.gold_turns t set status = 'resolved'
    from public.gold_chest_offers o
    where t.room_id=p_room_id and t.player_id=auth.uid() and t.offer_id=p_offer_id
      and t.status='awaiting_target' and o.offer_id=t.offer_id and o.status='awaiting_target'
      and o.target_expires_at is not null and o.target_expires_at <= now();
  if not found then return false; end if;
  update public.gold_chest_offers set timed_out=true where offer_id=p_offer_id;
  return true;
end;
$$;

create function quiz_private.offer_room(p_offer_id uuid)
returns uuid language plpgsql stable set search_path = ''
as $$
declare room uuid;
begin
  select room_id into room from public.gold_chest_offers
    where offer_id = p_offer_id and player_id = auth.uid() and status in ('pending','awaiting_target');
  if room is null then raise exception 'stale_offer'; end if;
  return room;
end;
$$;

create function public.expire_chest_target(p_offer_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms := quiz_private.lock_gold_player(quiz_private.offer_room(p_offer_id),true);
begin
  if not exists (select from quiz_private.gold_turns where room_id=r.id and player_id=auth.uid()
      and offer_id=p_offer_id and status='awaiting_target') then raise exception 'stale_offer'; end if;
  return jsonb_build_object('expired',quiz_private.expire_target(r.id,p_offer_id));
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
    return jsonb_build_object('state', 'pick_target', 'status', t.status,
      'target_expires_at', (select target_expires_at from public.gold_chest_offers where offer_id=t.offer_id),
      'server_time',now(), 'offer_id', t.offer_id, 'selected_index', t.selected_index, 'chests', t.chests);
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
  if t.chests -> p_chest_index ->> 'kind' in ('steal', 'steal_10', 'steal_25', 'swap') then
    if not r.allow_steal_swap then raise exception 'invalid_target'; end if;
    -- Reopening the selected chest must never extend its original deadline.
    t.status := 'awaiting_target';
    update quiz_private.gold_turns set status = t.status, selected_index = t.selected_index
      where room_id = r.id and player_id = auth.uid() and status = 'pending';
  else
    v_delta := quiz_private.pay_chest(t, null);
    t.status := 'resolved';
  end if;
  return jsonb_build_object('offer_id', t.offer_id, 'status', t.status, 'selected_index', t.selected_index,
    'chests', t.chests, 'gold_delta', v_delta, 'server_time', now(),
    'target_expires_at', (select target_expires_at from public.gold_chest_offers where offer_id=t.offer_id));
end;
$$;

create or replace function public.resolve_chest_target(p_room_id uuid, p_offer_id uuid, p_target_player_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.game_rooms;
  t quiz_private.gold_turns;
  deadline timestamptz;
  effect text;
  amount int;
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

  -- 004 draws fixed-amount steal chests. Normalize percentage variants in
  -- memory so the original balance caps and Realtime 'steal' events still apply.
  effect := t.chests -> t.selected_index ->> 'kind';
  if effect in ('steal_10','steal_25') then
    select floor(gold::numeric * case effect when 'steal_10' then .10 else .25 end)::int into amount
      from public.room_players where room_id=r.id and player_id=p_target_player_id and kicked_at is null;
    if not found then raise exception 'invalid_target'; end if;
    t.chests := jsonb_set(t.chests, array[t.selected_index::text], jsonb_build_object('kind','steal','amount',amount));
  end if;
  return jsonb_build_object('gold_delta', quiz_private.pay_chest(t, p_target_player_id));
end;
$$;

-- Short entry points and legacy entry points share the same locks and checks.
create function public.open_gold_chest(p_offer_id uuid, p_picked_index int)
returns jsonb language sql security definer set search_path = ''
as $$
  select public.open_gold_chest(quiz_private.offer_room(p_offer_id), p_offer_id, p_picked_index);
$$;

create function public.resolve_chest_target(p_offer_id uuid, p_target_player_id uuid)
returns jsonb language sql security definer set search_path = ''
as $$
  select public.resolve_chest_target(quiz_private.offer_room(p_offer_id), p_offer_id, p_target_player_id);
$$;

-- Email changes for students are locked by 003. Reserve exactly one teacher-
-- approved transition, then commit BOTH records inside Auth's own transaction.
create table quiz_private.student_code_changes (
  student_id uuid primary key references public.profiles(id) on delete cascade,
  request_id uuid not null unique default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  old_code text not null,
  new_code text not null unique,
  expires_at timestamptz not null default clock_timestamp() + interval '2 minutes'
);
revoke all on quiz_private.student_code_changes from public, anon, authenticated;

create function public.begin_student_code_change(
  p_student_id uuid, p_teacher_id uuid, p_old_code text, p_new_code text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare request uuid;
begin
  if not exists (select from public.profiles where id=p_teacher_id and role='teacher') then
    raise exception 'teacher_required';
  end if;
  if p_new_code is null or p_new_code !~ '^[0-9]{2}[1-6](0[1-9]|[1-9][0-9])[0-9]{2}$' then
    raise exception 'invalid_student_code';
  end if;
  if p_old_code = p_new_code then raise exception 'same_student_code'; end if;
  if not exists (select from public.profiles p join auth.users u on u.id=p.id
    where p.id=p_student_id and p.role='student' and p.student_code=p_old_code and u.is_anonymous is not true
      and lower(u.email) in (p_old_code || '@student.local',p_old_code || '@student.eomssam.local')) then
    raise exception 'invalid_student';
  end if;
  if exists (select from public.profiles where student_code=p_new_code and id<>p_student_id) then
    raise exception 'duplicate_student_code';
  end if;
  delete from quiz_private.student_code_changes where expires_at <= clock_timestamp();
  insert into quiz_private.student_code_changes(student_id,teacher_id,old_code,new_code)
    values(p_student_id,p_teacher_id,p_old_code,p_new_code)
    on conflict do nothing returning request_id into request;
  if request is null then raise exception 'code_change_in_progress'; end if;
  return request;
end;
$$;

create function public.cancel_student_code_change(p_student_id uuid, p_request_id uuid)
returns void language sql security definer set search_path = ''
as $$
  delete from quiz_private.student_code_changes where student_id=p_student_id and request_id=p_request_id;
$$;

create or replace function quiz_private.protect_student_identity()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  change quiz_private.student_code_changes;
  classroom text;
begin
  if old.is_anonymous and new.is_anonymous is not true then raise exception 'student_identity_locked'; end if;
  if old.email is distinct from new.email and
    (old.email ~* '@student([.]eomssam)?[.]local$' or new.email ~* '@student([.]eomssam)?[.]local$') then
    delete from quiz_private.student_code_changes c where c.student_id=old.id
      and c.expires_at > clock_timestamp()
      and lower(old.email) in (c.old_code || '@student.local',c.old_code || '@student.eomssam.local')
      and new.email=c.new_code || '@student.eomssam.local'
      and exists(select from public.profiles where id=c.teacher_id and role='teacher')
      returning * into change;
    if not found or new.is_anonymous or old.is_anonymous then raise exception 'student_identity_locked'; end if;
    classroom := substr(change.new_code,3,1) || '학년 ' || substr(change.new_code,4,2)::int || '반';
    update public.profiles set student_code=change.new_code, class_name=classroom
      where id=old.id and role='student' and student_code=change.old_code;
    if not found then raise exception 'student_identity_locked'; end if;
    new.raw_user_meta_data := coalesce(new.raw_user_meta_data,'{}'::jsonb) ||
      jsonb_build_object('student_code',change.new_code,'class_name',classroom);
  end if;
  return new;
end;
$$;

revoke all on function quiz_private.protect_student_identity(), quiz_private.get_battle_arena(uuid),
  quiz_private.sync_gold_offer(), quiz_private.target_deadline(public.game_rooms),
  quiz_private.expire_target(uuid,uuid), quiz_private.offer_room(uuid),
  public.begin_student_code_change(uuid,uuid,text,text), public.cancel_student_code_change(uuid,uuid),
  public.create_game_room(uuid,boolean), public.create_gold_room(uuid,int,boolean,boolean,int),
  public.create_battle_royale_room(uuid,int,boolean), public.get_battle_arena(uuid),
  public.expire_chest_target(uuid), public.open_gold_chest(uuid,int), public.resolve_chest_target(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.begin_student_code_change(uuid,uuid,text,text),
  public.cancel_student_code_change(uuid,uuid) to service_role;
grant execute on function public.create_game_room(uuid,boolean), public.create_gold_room(uuid,int,boolean,boolean,int),
  public.create_battle_royale_room(uuid,int,boolean), public.get_battle_arena(uuid), public.expire_chest_target(uuid),
  public.open_gold_chest(uuid,int), public.resolve_chest_target(uuid,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

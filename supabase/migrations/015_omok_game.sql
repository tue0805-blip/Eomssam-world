-- 015: Omok uses its own board, clock, records and daily XP budget.
begin;

alter table public.platform_settings
  add column omok_enabled boolean not null default true,
  add column omok_daily_xp_cap int not null default 60
    check (omok_daily_xp_cap=0 or omok_daily_xp_cap between 20 and 200);
alter table public.profiles
  add column omok_wins int not null default 0,
  add column omok_losses int not null default 0,
  add column omok_draws int not null default 0;

create table public.omok_rooms (
  id uuid primary key default gen_random_uuid(),
  pin_code text unique not null check (pin_code ~ '^[0-9]{6}$'),
  allowed_grade_key text check (btrim(allowed_grade_key)<>''),
  host_user_id uuid not null references auth.users(id) on delete cascade,
  black_user_id uuid references auth.users(id) on delete set null,
  white_user_id uuid references auth.users(id) on delete set null,
  status text not null default 'waiting' check (status in ('waiting','playing','finished')),
  rule_mode text not null default 'standard' check (rule_mode in ('standard','free')),
  turn_time_sec int not null default 30 check (turn_time_sec in (15,30,60)),
  random_colors boolean not null default true,
  board jsonb not null default to_jsonb(array_fill(0,array[225]))
    check (jsonb_typeof(board)='array' and jsonb_array_length(board)=225
           and board <@ '[0,1,2]'::jsonb),
  current_turn int not null default 1 check (current_turn in (1,2)),
  move_count int not null default 0 check (move_count between 0 and 225),
  last_move_x int check (last_move_x between 0 and 14),
  last_move_y int check (last_move_y between 0 and 14),
  turn_started_at timestamptz,
  turn_ends_at timestamptz,
  paused_at timestamptz,
  winner_user_id uuid references auth.users(id) on delete set null,
  win_reason text check (win_reason in ('five_in_a_row','timeout','resign','draw','closed')),
  winning_line jsonb,
  black_xp_awarded int check (black_xp_awarded between 0 and 20),
  white_xp_awarded int check (white_xp_awarded between 0 and 20),
  settled_cap int,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  check (black_user_id<>white_user_id),
  check ((status='finished')=(finished_at is not null) and (status='finished')=(win_reason is not null)),
  check ((black_xp_awarded is null)=(white_xp_awarded is null))
);
create unique index omok_one_host on public.omok_rooms(host_user_id) where status<>'finished';
create index omok_grade on public.omok_rooms(allowed_grade_key,created_at desc) where status<>'finished';
create index omok_black_day on public.omok_rooms(black_user_id,finished_at) where status='finished';
create index omok_white_day on public.omok_rooms(white_user_id,finished_at) where status='finished';

alter table public.omok_rooms enable row level security;
revoke all on public.omok_rooms from public,anon,authenticated;
grant select on public.omok_rooms to authenticated;
create policy omok_read on public.omok_rooms for select to authenticated using (
  (select quiz_private.is_teacher()) or (
    allowed_grade_key=(select quiz_private.my_room_grade()) and
    (select omok_enabled from public.platform_settings where id=1) and
    (status='playing' or (status='waiting' and created_at > now()-interval '30 minutes')
     or (select auth.uid()) in (black_user_id,white_user_id))
  )
);
alter publication supabase_realtime add table public.omok_rooms;

-- A null grade denotes a teacher test. Never accept a grade or identity from the client.
create function quiz_private.omok_grade()
returns text language plpgsql stable set search_path = ''
as $$
declare
  me public.profiles;
  grade text;
begin
  if quiz_private.is_teacher() then return null; end if;
  me := quiz_private.explorer_student();
  grade := public.extract_grade_key(me.student_code,me.class_name);
  if nullif(btrim(grade),'') is null then raise exception '학년 정보를 선생님께 확인해 주세요.'; end if;
  return grade;
end;
$$;

-- Lock settings before a room. Disabling play and accepting a move cannot interleave.
create function quiz_private.omok_gate()
returns text language plpgsql set search_path = ''
as $$
declare
  grade text := quiz_private.omok_grade();
  enabled boolean;
begin
  select omok_enabled into strict enabled from public.platform_settings where id=1 for share;
  if grade is not null and not enabled then
    raise exception '현재 선생님이 오목 아레나를 잠시 닫아 두었습니다.';
  end if;
  return grade;
end;
$$;

create function quiz_private.omok_today(p_uid uuid)
returns int language sql stable set search_path = ''
as $$
  select coalesce(sum(case when black_user_id=p_uid then black_xp_awarded else white_xp_awarded end),0)::int
  from public.omok_rooms
  where status='finished' and (black_user_id=p_uid or white_user_id=p_uid)
    and finished_at>=date_trunc('day',now(),'Asia/Seoul')
    and finished_at<date_trunc('day',now(),'Asia/Seoul')+interval '24 hours';
$$;

-- Only callable by the owner of the definer RPCs. Both profile locks precede
-- the daily totals, in UUID order even when two games end concurrently.
create function quiz_private._settle_omok_room(p_room_id uuid)
returns void language plpgsql set search_path = ''
as $$
declare
  r public.omok_rooms;
  p public.profiles;
  cap int;
  reward int;
  black_xp int := 0;
  white_xp int := 0;
begin
  select * into r from public.omok_rooms where id=p_room_id and status='finished'
    and black_xp_awarded is null for update;
  if not found then return; end if;
  select omok_daily_xp_cap into strict cap from public.platform_settings where id=1;
  if r.win_reason<>'closed' and r.black_user_id is not null and r.white_user_id is not null
      and r.allowed_grade_key is not null and r.move_count>=4 then
    perform id from public.profiles where id in (r.black_user_id,r.white_user_id)
      order by id for no key update;
    for p in select * from public.profiles where id in (r.black_user_id,r.white_user_id)
        and role='student' and approval_status='approved' loop
      reward := 0;
      if r.move_count>=10 and cap>0 then
        reward := least(greatest(0,cap-quiz_private.omok_today(p.id)),
          case when r.win_reason='draw' then 10 when p.id=r.winner_user_id then 20 else 5 end);
      end if;
      update public.profiles set total_xp=total_xp+reward,
        omok_wins=omok_wins+case when p.id=r.winner_user_id then 1 else 0 end,
        omok_draws=omok_draws+case when r.win_reason='draw' then 1 else 0 end,
        omok_losses=omok_losses+case when p.id<>r.winner_user_id then 1 else 0 end
        where id=p.id;
      if p.id=r.black_user_id then black_xp:=reward; else white_xp:=reward; end if;
    end loop;
  end if;
  update public.omok_rooms set black_xp_awarded=black_xp,white_xp_awarded=white_xp,settled_cap=cap
    where id=r.id;

  -- A finished room disappears from non-player RLS. Invalidate only that grade's lounge.
  if r.allowed_grade_key is not null then
    insert into public.student_room_updates(grade_key) values(r.allowed_grade_key)
      on conflict(grade_key) do update set changed_at=clock_timestamp();
  end if;
end;
$$;

create function quiz_private.end_omok(p_room_id uuid,p_reason text,p_winner uuid,p_line jsonb default null)
returns void language plpgsql set search_path = ''
as $$
begin
  update public.omok_rooms set status='finished',winner_user_id=p_winner,win_reason=p_reason,
    winning_line=p_line,finished_at=now(),paused_at=null
    where id=p_room_id and status<>'finished';
  if found then perform quiz_private._settle_omok_room(p_room_id); end if;
end;
$$;

-- Explicit player projection. Full names only within the grade or for teachers.
create function quiz_private.omok_card(r public.omok_rooms)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'room_id',r.id,'pin_code',r.pin_code,'allowed_grade_key',r.allowed_grade_key,
    'rule_mode',r.rule_mode,'turn_time_sec',r.turn_time_sec,'random_colors',r.random_colors,
    'status',r.status,'move_count',r.move_count,
    'black', (select jsonb_build_object('display_name',coalesce(p.display_name,'선생님'),
      'avatar_id',p.avatar_id,'is_me',p.id=auth.uid()) from public.profiles p where p.id=r.black_user_id),
    'white', (select jsonb_build_object('display_name',coalesce(p.display_name,'선생님'),
      'avatar_id',p.avatar_id,'is_me',p.id=auth.uid()) from public.profiles p where p.id=r.white_user_id));
$$;

create function public.get_omok_lobby()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  grade text := quiz_private.omok_grade();
  cfg public.platform_settings;
  me public.profiles;
  rooms jsonb;
begin
  select * into strict cfg from public.platform_settings where id=1;
  select * into strict me from public.profiles where id=auth.uid();
  if grade is null or cfg.omok_enabled then
    select jsonb_agg(quiz_private.omok_card(r) order by r.created_at desc,r.id)
      into rooms from public.omok_rooms r where
        (grade is null or r.allowed_grade_key=grade) and
        (r.status='playing' or (r.status='waiting' and r.created_at>now()-interval '30 minutes'));
  end if;
  return jsonb_build_object('omok_enabled',cfg.omok_enabled,'omok_daily_xp_cap',cfg.omok_daily_xp_cap,
    'grade_key',grade,'today_omok_xp',quiz_private.omok_today(me.id),
    'omok_wins',me.omok_wins,'omok_draws',me.omok_draws,'omok_losses',me.omok_losses,
    'rooms',coalesce(rooms,'[]'::jsonb));
end;
$$;

-- Read-only recovery, including finished games. Loading a link never takes a seat.
create function public.get_omok_room(p_pin_code text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  grade text := quiz_private.omok_grade();
  r public.omok_rooms;
begin
  if grade is not null and not (select omok_enabled from public.platform_settings where id=1)
    then return jsonb_build_object('locked',true); end if;
  select * into r from public.omok_rooms where pin_code=p_pin_code;
  if not found then raise exception 'invalid_pin'; end if;
  if grade is not null and grade is distinct from r.allowed_grade_key
    then raise exception '같은 학년 학생만 입장할 수 있는 방입니다.'; end if;
  if grade is not null and auth.uid() is distinct from r.black_user_id
      and auth.uid() is distinct from r.white_user_id and r.status<>'waiting'
    then raise exception '대국에 참가한 사람만 볼 수 있습니다.'; end if;
  if r.status='waiting' and r.created_at<=now()-interval '30 minutes'
    then raise exception '대기 시간이 지나 방이 만료되었습니다.'; end if;
  return quiz_private.omok_card(r) || jsonb_build_object(
    'locked',false,'board',r.board,'current_turn',r.current_turn,
    'last_move_x',r.last_move_x,'last_move_y',r.last_move_y,
    'turn_started_at',r.turn_started_at,'turn_ends_at',r.turn_ends_at,'paused',r.paused_at is not null,
    'server_now',clock_timestamp(),'win_reason',r.win_reason,'winning_line',r.winning_line,
    'winner',case when r.winner_user_id=r.black_user_id then 1 when r.winner_user_id=r.white_user_id then 2 end,
    'my_xp',case when auth.uid()=r.black_user_id then r.black_xp_awarded
                 when auth.uid()=r.white_user_id then r.white_xp_awarded end,
    'settled_cap',r.settled_cap);
end;
$$;
-- The normal two-argument entry point below always enables random assignment.
create function public.create_omok_room(p_rule_mode text,p_turn_time_sec int,p_random_colors boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  grade text := quiz_private.omok_gate();
  existing public.omok_rooms;
  pin text;
  room_id uuid;
begin
  if p_rule_mode is null or p_rule_mode not in ('standard','free')
      or p_turn_time_sec is null or p_turn_time_sec not in (15,30,60) or p_random_colors is null
    then raise exception '오목 규칙과 제한시간을 확인해 주세요.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('omok:'||auth.uid()::text,0));
  select * into existing from public.omok_rooms where host_user_id=auth.uid()
    and status<>'finished' for update;
  if found then
    if existing.status='waiting' and existing.created_at<=now()-interval '30 minutes' then
      perform quiz_private.end_omok(existing.id,'closed',null);
    else
      raise exception '이미 개설한 오목 방이 있습니다. 기존 방으로 돌아가 주세요.';
    end if;
  end if;
  for attempt in 1..40 loop
    pin := lpad(floor(random()*1000000)::int::text,6,'0');
    insert into public.omok_rooms(pin_code,allowed_grade_key,host_user_id,black_user_id,
      rule_mode,turn_time_sec,random_colors)
      values(pin,grade,auth.uid(),auth.uid(),p_rule_mode,p_turn_time_sec,p_random_colors)
      on conflict(pin_code) do nothing returning id into room_id;
    if found then return jsonb_build_object('room_id',room_id,'pin_code',pin); end if;
  end loop;
  raise exception 'pin_unavailable';
end;
$$;

create function public.create_omok_room(p_rule_mode text default 'standard',p_turn_time_sec int default 30)
returns jsonb language sql security definer set search_path = ''
as $$
  select public.create_omok_room(p_rule_mode,p_turn_time_sec,true);
$$;

create function public.join_omok_room(p_pin_code text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  grade text := quiz_private.omok_gate();
  r public.omok_rooms;
  swap boolean;
begin
  select * into r from public.omok_rooms where pin_code=p_pin_code for update;
  if not found then raise exception 'invalid_pin'; end if;
  if grade is distinct from r.allowed_grade_key then
    if grade is null then raise exception '교사는 교사 테스트 방에만 참가할 수 있습니다.'; end if;
    raise exception '같은 학년 학생만 입장할 수 있는 방입니다.';
  end if;
  if r.status='waiting' and r.created_at<=now()-interval '30 minutes'
    then raise exception '대기 시간이 지나 방이 만료되었습니다.'; end if;
  if auth.uid() is distinct from r.black_user_id and auth.uid() is distinct from r.white_user_id then
    if r.status<>'waiting' or r.white_user_id is not null
      then raise exception '이미 대국이 시작되었거나 종료된 방입니다.'; end if;
    if grade is not null and not exists (
      select from public.profiles where id=r.host_user_id and role='student' and approval_status='approved'
        and not must_change_password and public.extract_grade_key(student_code,class_name)=grade
    ) then raise exception '방장 정보를 확인할 수 없습니다.'; end if;
    swap := r.random_colors and random()<0.5;
    update public.omok_rooms set
      black_user_id=case when swap then auth.uid() else r.host_user_id end,
      white_user_id=case when swap then r.host_user_id else auth.uid() end,
      status='playing',started_at=now(),current_turn=1,turn_started_at=now(),
      turn_ends_at=now()+make_interval(secs=>r.turn_time_sec)
      where id=r.id;
  end if;
  return jsonb_build_object('room_id',r.id,'pin_code',r.pin_code);
end;
$$;

create function quiz_private.lock_omok(p_room_id uuid)
returns public.omok_rooms language plpgsql set search_path = ''
as $$
declare
  grade text := quiz_private.omok_gate();
  r public.omok_rooms;
begin
  select * into r from public.omok_rooms where id=p_room_id for update;
  if not found or r.allowed_grade_key is distinct from grade
      or (auth.uid() is distinct from r.black_user_id and auth.uid() is distinct from r.white_user_id)
    then raise exception '대국 참가자만 이용할 수 있습니다.'; end if;
  return r;
end;
$$;

-- Return true only after the grace period. The caller holds the row lock.
-- Never raise after closing, since an exception would roll back the settlement.
create function quiz_private.omok_timeout(r public.omok_rooms)
returns boolean language plpgsql set search_path = ''
as $$
begin
  if r.status='playing' and r.paused_at is null and now()>r.turn_ends_at+interval '1 second' then
    perform quiz_private.end_omok(r.id,'timeout',
      case when r.current_turn=1 then r.white_user_id else r.black_user_id end);
    return true;
  end if;
  return false;
end;
$$;

-- Scan both ends of each axis without wrapping at a board edge. Even after a
-- five is found, another axis may make a black standard move illegal.
create function quiz_private.omok_line(p_board jsonb,p_x int,p_y int,p_color int,p_rule text)
returns jsonb language plpgsql immutable set search_path = ''
as $$
declare
  dx int;
  dy int;
  sign int;
  x int;
  y int;
  lo int;
  hi int;
  first_idx int;
  line jsonb;
begin
  for dx,dy in values(1,0),(0,1),(1,1),(1,-1) loop
    lo:=0;
    hi:=0;
    foreach sign in array array[-1,1] loop
      for step in 1..14 loop
        x:=p_x+dx*sign*step;
        y:=p_y+dy*sign*step;
        exit when x not between 0 and 14 or y not between 0 and 14;
        exit when (p_board->>(y*15+x))::int<>p_color;
        if sign=-1 then lo:=-step; else hi:=step; end if;
      end loop;
    end loop;
    if hi-lo>=5 and p_rule='standard' and p_color=1 then
      raise exception '표준 규칙에서는 흑돌 6목(장목)을 둘 수 없습니다.';
    end if;
    if hi-lo>=4 and line is null then
      first_idx:=greatest(lo,-4);
      select jsonb_agg(jsonb_build_object('x',p_x+dx*i,'y',p_y+dy*i) order by i) into line
        from generate_series(first_idx,first_idx+4) as i;
    end if;
  end loop;
  return line;
end;
$$;

create function public.place_omok_stone(p_room_id uuid,p_x int,p_y int,p_expected_move int)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.omok_rooms;
  line jsonb;
begin
  if p_x is null or p_y is null or p_x not between 0 and 14 or p_y not between 0 and 14
    then raise exception '오목판 안의 교차점을 선택해 주세요.'; end if;
  r := quiz_private.lock_omok(p_room_id);
  if r.status<>'playing' then raise exception '진행 중인 대국이 아닙니다.'; end if;
  if auth.uid() is distinct from (case when r.current_turn=1 then r.black_user_id else r.white_user_id end)
    then raise exception '내 차례에만 착수할 수 있습니다.'; end if;
  if quiz_private.omok_timeout(r) then return; end if;
  if p_expected_move is not null and p_expected_move<>r.move_count
    then raise exception '대국이 진행되었습니다. 다시 위치를 확인해 주세요.'; end if;
  if (r.board->>(p_y*15+p_x))::int<>0 then raise exception '이미 돌이 놓인 자리입니다.'; end if;
  r.board:=jsonb_set(r.board,array[(p_y*15+p_x)::text],to_jsonb(r.current_turn),false);
  line:=quiz_private.omok_line(r.board,p_x,p_y,r.current_turn,r.rule_mode);
  -- Publish the stone together with the next turn or final position.
  if line is not null or r.move_count+1=225 then
    update public.omok_rooms set board=r.board,move_count=r.move_count+1,
      last_move_x=p_x,last_move_y=p_y,status='finished',finished_at=now(),
      win_reason=case when line is not null then 'five_in_a_row' else 'draw' end,
      winner_user_id=case when line is not null then auth.uid() end,winning_line=line
      where id=r.id;
    perform quiz_private._settle_omok_room(r.id);
  else
    update public.omok_rooms set board=r.board,move_count=r.move_count+1,
      last_move_x=p_x,last_move_y=p_y,current_turn=3-r.current_turn,turn_started_at=now(),
      turn_ends_at=now()+make_interval(secs=>r.turn_time_sec) where id=r.id;
  end if;
end;
$$;

create function public.place_omok_stone(p_room_id uuid,p_x int,p_y int)
returns void language sql security definer set search_path = ''
as $$
  select public.place_omok_stone(p_room_id,p_x,p_y,null);
$$;

create function public.claim_omok_timeout(p_room_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  r public.omok_rooms := quiz_private.lock_omok(p_room_id);
begin
  return r.status='finished' or quiz_private.omok_timeout(r);
end;
$$;

create function public.resign_omok_room(p_room_id uuid,p_waiting_only boolean default false)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.omok_rooms := quiz_private.lock_omok(p_room_id);
begin
  if r.status='waiting' and r.host_user_id=auth.uid() then
    perform quiz_private.end_omok(r.id,'closed',null);
  elsif r.status='playing' and p_waiting_only then
    raise exception '상대가 입장해 대국이 시작되었습니다.';
  elsif r.status='playing' and not quiz_private.omok_timeout(r) then
    perform quiz_private.end_omok(r.id,'resign',
      case when auth.uid()=r.black_user_id then r.white_user_id else r.black_user_id end);
  end if;
end;
$$;

create function public.teacher_close_omok_room(p_room_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not quiz_private.is_teacher() then raise exception 'teacher_required'; end if;
  perform from public.omok_rooms where id=p_room_id for update;
  if not found then raise exception 'invalid_pin'; end if;
  perform quiz_private.end_omok(p_room_id,'closed',null);
end;
$$;

create function public.update_omok_settings(p_enabled boolean,p_daily_xp_cap int)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  was_enabled boolean;
  stamp timestamptz;
begin
  if not quiz_private.is_teacher() then raise exception 'teacher_required'; end if;
  if p_enabled is null or p_daily_xp_cap is null or
      (p_daily_xp_cap<>0 and p_daily_xp_cap not between 20 and 200)
    then raise exception '오목 XP 한도는 0 또는 20~200 XP로 설정해 주세요.'; end if;
  select omok_enabled into strict was_enabled from public.platform_settings where id=1 for update;
  stamp:=clock_timestamp();
  update public.platform_settings set omok_enabled=p_enabled,omok_daily_xp_cap=p_daily_xp_cap,
    updated_at=stamp,updated_by=auth.uid() where id=1;
  if was_enabled and not p_enabled then
    update public.omok_rooms set paused_at=stamp where status='playing' and allowed_grade_key is not null;
  elsif not was_enabled and p_enabled then
    update public.omok_rooms set turn_started_at=turn_started_at+(stamp-paused_at),
      turn_ends_at=turn_ends_at+(stamp-paused_at),paused_at=null
      where status='playing' and paused_at is not null;
  end if;
end;
$$;

revoke all on function quiz_private.omok_grade(),quiz_private.omok_gate(),quiz_private.omok_today(uuid),
  quiz_private._settle_omok_room(uuid),quiz_private.end_omok(uuid,text,uuid,jsonb),
  quiz_private.omok_card(public.omok_rooms),quiz_private.lock_omok(uuid),
  quiz_private.omok_timeout(public.omok_rooms),quiz_private.omok_line(jsonb,int,int,int,text)
  from public,anon,authenticated;
revoke all on function public.get_omok_lobby(),public.get_omok_room(text),
  public.create_omok_room(text,int),public.create_omok_room(text,int,boolean),public.join_omok_room(text),
  public.place_omok_stone(uuid,int,int),public.place_omok_stone(uuid,int,int,int),
  public.claim_omok_timeout(uuid),public.resign_omok_room(uuid,boolean),public.teacher_close_omok_room(uuid),
  public.update_omok_settings(boolean,int) from public,anon,authenticated;
grant execute on function public.get_omok_lobby(),public.get_omok_room(text),
  public.create_omok_room(text,int),public.create_omok_room(text,int,boolean),public.join_omok_room(text),
  public.place_omok_stone(uuid,int,int),public.place_omok_stone(uuid,int,int,int),
  public.claim_omok_timeout(uuid),public.resign_omok_room(uuid,boolean),public.teacher_close_omok_room(uuid),
  public.update_omok_settings(boolean,int) to authenticated;

notify pgrst,'reload schema';
commit;

-- Single-player practice, after 012_student_hosted_rooms.sql.
begin;

alter table public.platform_settings
  add column solo_mode_enabled boolean not null default true,
  add column solo_daily_xp_cap int not null default 150
    check (solo_daily_xp_cap = 0 or solo_daily_xp_cap between 50 and 1000);

create table public.solo_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  quiz_set_id uuid not null references public.quiz_sets(id) on delete cascade,
  solo_mode text not null check (solo_mode in ('study','survival','review_wrong')),
  status text not null default 'playing' check (status in ('playing','finished')),
  question_queue uuid[] not null check (cardinality(question_queue) > 0),
  current_index int not null default 0 check (current_index between 0 and cardinality(question_queue)),
  total_questions int not null default 0 check (total_questions >= 0),
  hp int not null default 3 check (hp between 0 and 3),
  max_hp int not null default 3 check (max_hp=3),
  score int not null default 0 check (score >= 0),
  correct_count int not null default 0 check (correct_count >= 0),
  wrong_count int not null default 0 check (wrong_count >= 0),
  current_streak int not null default 0 check (current_streak >= 0),
  max_streak int not null default 0 check (max_streak >= current_streak),
  wave int not null default 1 check (wave > 0),
  shuffle_choices boolean not null default true,
  xp_awarded int check (xp_awarded between 0 and 60),
  daily_cap_reached boolean not null default false,
  is_record boolean not null default false,
  ended_early boolean not null default false,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  check (current_index=correct_count+wrong_count),
  check ((status='finished')=(finished_at is not null) and (status='finished')=(xp_awarded is not null))
);
create index solo_user_runs on public.solo_sessions(user_id,finished_at desc) where status='finished';
create index solo_quiz_records on public.solo_sessions(quiz_set_id,user_id,solo_mode);

create table public.solo_answers (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.solo_sessions(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  step_index int not null check (step_index >= 0),
  selected_index int not null check (selected_index between 0 and 3),
  is_correct boolean not null,
  earned_points int not null default 0 check (earned_points >= 0),
  answered_at timestamptz not null default now(),
  unique (session_id,step_index)
);
create index solo_question_answers on public.solo_answers(question_id);
alter table public.solo_sessions enable row level security;
alter table public.solo_answers enable row level security;
-- No client policies or Realtime publication. Even the owner only sees RPC projections.
revoke all on public.solo_sessions, public.solo_answers from public,anon,authenticated;

-- Keep the question IDs of solo-only sets intact. Reuse the existing quiz
-- validator, teacher lock, multiplayer versioning and visibility setting.
create or replace function public.save_quiz(p_quiz_set_id uuid,p_title text,p_questions jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  edit_id uuid := p_quiz_set_id;
  saved_id uuid;
begin
  if edit_id is not null then
    perform quiz_private.lock_quiz(edit_id,true);
    if exists (select from public.solo_sessions where quiz_set_id=edit_id) then
      update public.quiz_sets set archived=true where id=edit_id;
      edit_id := null;
    end if;
  end if;
  saved_id := quiz_private.save_quiz(edit_id,p_title,p_questions);
  if p_quiz_set_id is not null and saved_id <> p_quiz_set_id then
    update public.quiz_sets set is_student_playable =
      (select is_student_playable from public.quiz_sets where id=p_quiz_set_id)
      where id=saved_id;
  end if;
  return saved_id;
end;
$$;

create function quiz_private.solo_user()
returns public.profiles language plpgsql stable set search_path = ''
as $$
declare
  me public.profiles;
begin
  if quiz_private.is_teacher() then
    select * into strict me from public.profiles where id=auth.uid();
    return me;
  end if;
  return quiz_private.explorer_student();
end;
$$;

create function quiz_private.check_solo_access(p_quiz uuid)
returns void language plpgsql stable set search_path = ''
as $$
declare
  me public.profiles := quiz_private.solo_user();
begin
  if me.role='teacher' then return; end if;
  if not exists (select from public.platform_settings where id=1 and solo_mode_enabled)
    then raise exception 'solo_disabled'; end if;
  if not exists (select from public.quiz_sets where id=p_quiz and is_student_playable)
    then raise exception 'solo_quiz_unavailable'; end if;
end;
$$;

create function quiz_private.today_solo_xp(p_user_id uuid)
returns int language sql stable set search_path = ''
as $$
  select coalesce(sum(xp_awarded),0)::int from public.solo_sessions
    where user_id=p_user_id and status='finished'
      and finished_at >= date_trunc('day',now(),'Asia/Seoul')
      and finished_at < date_trunc('day',now(),'Asia/Seoul') + interval '24 hours';
$$;

create function public.update_solo_mode_settings(p_enabled boolean,p_daily_xp_cap int)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not quiz_private.is_teacher() then raise exception 'teacher_required'; end if;
  if p_enabled is null or p_daily_xp_cap is null or
    (p_daily_xp_cap<>0 and p_daily_xp_cap not between 50 and 1000)
    then raise exception 'invalid_solo_settings'; end if;
  update public.platform_settings set solo_mode_enabled=p_enabled,solo_daily_xp_cap=p_daily_xp_cap,
    updated_at=clock_timestamp(),updated_by=auth.uid() where id=1;
end;
$$;

create function public.get_solo_catalog()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  me public.profiles := quiz_private.solo_user();
  cfg public.platform_settings;
  today int := quiz_private.today_solo_xp(me.id);
  quizzes jsonb;
  recent jsonb;
  active_run jsonb;
begin
  select * into strict cfg from public.platform_settings where id=1;
  if cfg.solo_mode_enabled or me.role='teacher' then
    with records as (
      select quiz_set_id, count(*)::int as play_count,
        max(round(100.0 * correct_count / nullif(current_index,0),1))
          filter(where solo_mode='study' and not ended_early) as best_study_accuracy,
        max(score) filter(where solo_mode='survival') as best_survival_score,
        max(max_streak) filter(where solo_mode='survival') as best_survival_streak
      from public.solo_sessions where user_id=me.id and status='finished' group by quiz_set_id
    ), catalog as (
      select q.id,q.title,q.created_at,(select count(*) from public.questions where quiz_set_id=q.id) as question_count,
        coalesce(r.play_count,0) as play_count,r.best_study_accuracy,r.best_survival_score,r.best_survival_streak
      from public.quiz_sets q left join records r on r.quiz_set_id=q.id
      where not q.archived and (me.role='teacher' or q.is_student_playable)
    )
    select jsonb_agg(to_jsonb(c)-'created_at' order by c.created_at desc,c.id) into quizzes
      from catalog c where c.question_count>0;

    select jsonb_agg(to_jsonb(h) order by h.finished_at desc,h.session_id) into recent from (
      select s.id as session_id,q.title as quiz_title,s.solo_mode,s.finished_at,s.score,
        s.correct_count,s.wrong_count,s.max_streak,s.xp_awarded,s.ended_early
      from public.solo_sessions s join public.quiz_sets q on q.id=s.quiz_set_id
      where s.user_id=me.id and s.status='finished' and (me.role='teacher' or q.is_student_playable)
      order by s.finished_at desc,s.id limit 10
    ) h;
    select jsonb_build_object('session_id',s.id,'quiz_title',q.title,'solo_mode',s.solo_mode,
      'current_index',s.current_index) into active_run
      from public.solo_sessions s join public.quiz_sets q on q.id=s.quiz_set_id
      where s.user_id=me.id and s.status='playing' and (me.role='teacher' or q.is_student_playable)
      order by s.started_at desc,s.id limit 1;
  end if;
  return jsonb_build_object('solo_mode_enabled',cfg.solo_mode_enabled,'solo_daily_xp_cap',cfg.solo_daily_xp_cap,
    'today_solo_xp',today,'remaining_daily_xp',greatest(0,cfg.solo_daily_xp_cap-today),
    'total_xp',me.total_xp,'quizzes',coalesce(quizzes,'[]'::jsonb),
    'recent_runs',coalesce(recent,'[]'::jsonb),'active_run',active_run);
end;
$$;
-- Build all state responses from an allowlist. Never serialize a session,
-- question or answer row in full, even on the teacher test path.
create function quiz_private.solo_snapshot(s public.solo_sessions)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  quiz public.quiz_sets;
  question jsonb;
  summary jsonb;
  mistakes jsonb;
  distinct_wrong int;
begin
  select * into strict quiz from public.quiz_sets where id=s.quiz_set_id;
  if s.status='playing' then
    select jsonb_build_object('id',q.id,'prompt',q.prompt,'options',q.options)
      into strict question from public.questions q
      where q.id=s.question_queue[s.current_index+1] and q.quiz_set_id=s.quiz_set_id;
  else
    select jsonb_agg(jsonb_build_object('step_index',a.step_index,'question_id',a.question_id,
      'prompt',q.prompt,'selected_text',q.options[a.selected_index+1],
      'correct_text',q.options[q.correct_index+1]) order by a.step_index),
      count(distinct a.question_id)::int into mistakes,distinct_wrong
    from public.solo_answers a join public.questions q on q.id=a.question_id
    where a.session_id=s.id and not a.is_correct;
    summary := jsonb_build_object('score',s.score,'correct_count',s.correct_count,'wrong_count',s.wrong_count,
      'accuracy',coalesce(round(100.0*s.correct_count/nullif(s.current_index,0),1),0),
      'max_streak',s.max_streak,'xp_awarded',s.xp_awarded,'daily_cap_reached',s.daily_cap_reached,
      'is_record',s.is_record,'ended_early',s.ended_early,'finished_at',s.finished_at,
      'can_replay',not quiz.archived,'wrong_question_count',distinct_wrong,
      'wrong_items',coalesce(mistakes,'[]'::jsonb));
  end if;
  return jsonb_build_object('session_state',jsonb_build_object(
    'session_id',s.id,'quiz_set_id',s.quiz_set_id,'quiz_title',quiz.title,
    'solo_mode',s.solo_mode,'status',s.status,'current_index',s.current_index,
    'total_questions',s.total_questions,'hp',s.hp,'max_hp',s.max_hp,'wave',s.wave,'score',s.score,
    'correct_count',s.correct_count,'wrong_count',s.wrong_count,'current_streak',s.current_streak,
    'max_streak',s.max_streak,'shuffle_choices',s.shuffle_choices),
    'question',question,'summary',summary);
end;
$$;

create function public.start_solo_session(
  p_quiz_set_id uuid,p_solo_mode text,p_shuffle_choices boolean default true,p_source_session_id uuid default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  queue uuid[];
  s public.solo_sessions;
begin
  if p_solo_mode is null or p_solo_mode not in ('study','survival','review_wrong')
    then raise exception 'invalid_mode'; end if;
  perform quiz_private.check_solo_access(p_quiz_set_id);
  -- Serialize with save_quiz and recheck visibility on the locked version.
  perform from public.quiz_sets where id=p_quiz_set_id and not archived
    and (is_student_playable or quiz_private.is_teacher()) for share;
  if not found then raise exception 'solo_quiz_unavailable'; end if;
  if p_solo_mode='review_wrong' then
    if not exists (select from public.solo_sessions where id=p_source_session_id
      and user_id=auth.uid() and quiz_set_id=p_quiz_set_id and status='finished')
      then raise exception 'solo_invalid_source'; end if;
    select array_agg(q.id order by random()) into queue from public.questions q
      where q.quiz_set_id=p_quiz_set_id and exists (select from public.solo_answers a
        where a.session_id=p_source_session_id and a.question_id=q.id and not a.is_correct);
    if queue is null then raise exception 'solo_no_mistakes'; end if;
  else
    select array_agg(id order by random()) into queue from public.questions where quiz_set_id=p_quiz_set_id;
    if queue is null then raise exception 'missing_question'; end if;
  end if;
  insert into public.solo_sessions(user_id,quiz_set_id,solo_mode,question_queue,total_questions,shuffle_choices)
    values(auth.uid(),p_quiz_set_id,p_solo_mode,queue,
      case when p_solo_mode='survival' then 0 else cardinality(queue) end, coalesce(p_shuffle_choices,true))
    returning * into s;
  return quiz_private.solo_snapshot(s);
end;
$$;

create function public.get_solo_session_state(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.solo_sessions;
begin
  select * into s from public.solo_sessions where id=p_session_id and user_id=auth.uid();
  if not found then raise exception 'solo_not_found'; end if;
  perform quiz_private.check_solo_access(s.quiz_set_id);
  return quiz_private.solo_snapshot(s);
end;
$$;

create function quiz_private.lock_solo_session(p_id uuid)
returns public.solo_sessions language plpgsql set search_path = ''
as $$
declare
  s public.solo_sessions;
begin
  select * into s from public.solo_sessions where id=p_id and user_id=auth.uid() for update;
  if not found then raise exception 'solo_not_found'; end if;
  perform quiz_private.check_solo_access(s.quiz_set_id);
  return s;
end;
$$;

-- The caller already owns the session lock. A separate per-user lock orders
-- finishes of different sessions, including simultaneous finishes on two devices.
create function quiz_private.settle_solo(s public.solo_sessions,p_early boolean)
returns public.solo_sessions language plpgsql set search_path = ''
as $$
declare
  me public.profiles;
  cap int;
  today int;
  award int := 0;
  reached boolean := false;
  record_set boolean := false;
begin
  perform from public.profiles where id=s.user_id for no key update;
  me := quiz_private.solo_user();
  select solo_daily_xp_cap into strict cap from public.platform_settings where id=1;
  if me.role='student' and s.solo_mode<>'review_wrong' and cap>0 then
    today := quiz_private.today_solo_xp(s.user_id);
    if s.correct_count>0 and (not p_early or s.correct_count>=3) then
      award := least(60,greatest(0,cap-today),s.correct_count*8 +
        case when s.solo_mode='study' and s.wrong_count=0 and s.correct_count>=5 then 20 else 0 end);
    end if;
    reached := today+award>=cap;
  end if;

  -- Only completed study runs compete for accuracy. Survival records can
  -- improve either the best score or the longest streak.
  if s.solo_mode='study' and not p_early and s.correct_count>0 then
    select s.correct_count > coalesce(max(correct_count),0) into record_set
      from public.solo_sessions where user_id=s.user_id and quiz_set_id=s.quiz_set_id
        and solo_mode='study' and status='finished' and not ended_early;
  elsif s.solo_mode='survival' then
    select s.score>coalesce(max(score),0) or s.max_streak>coalesce(max(max_streak),0) into record_set
      from public.solo_sessions where user_id=s.user_id and quiz_set_id=s.quiz_set_id
        and solo_mode='survival' and status='finished';
  end if;
  update public.solo_sessions set status='finished',finished_at=now(),ended_early=p_early,
    xp_awarded=award,daily_cap_reached=reached,is_record=record_set
    where id=s.id and user_id=auth.uid() and status='playing' and xp_awarded is null returning * into strict s;
  if award>0 then
    update public.profiles set total_xp=total_xp+award where id=s.user_id;
  end if;
  return s;
end;
$$;

create function public.finish_solo_session_early(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.solo_sessions := quiz_private.lock_solo_session(p_session_id);
begin
  if s.status='playing' then s := quiz_private.settle_solo(s,true); end if;
  return quiz_private.solo_snapshot(s);
end;
$$;
-- The UI includes the displayed step, so a delayed retry cannot answer the
-- following question. The two-parameter RPC below also supports simple clients.
create function public.submit_solo_answer(p_session_id uuid,p_selected_index int,p_expected_index int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.solo_sessions := quiz_private.lock_solo_session(p_session_id);
  q public.questions;
  correct boolean;
  points int := 0;
  streak int := 0;
  result jsonb;
begin
  if s.status<>'playing' or p_expected_index is distinct from s.current_index
    then raise exception 'solo_stale_step'; end if;
  select * into strict q from public.questions
    where id=s.question_queue[s.current_index+1] and quiz_set_id=s.quiz_set_id;
  if p_selected_index is null or p_selected_index<0 or p_selected_index>=cardinality(q.options)
    then raise exception 'invalid_option'; end if;
  correct := p_selected_index=q.correct_index;
  if correct then
    streak := s.current_streak+1;
    points := 100+least(streak,10)*20;
  end if;
  insert into public.solo_answers(session_id,question_id,step_index,selected_index,is_correct,earned_points)
    values(s.id,q.id,s.current_index,p_selected_index,correct,points);

  update public.solo_sessions set current_index=current_index+1,
    correct_count=correct_count+correct::int,wrong_count=wrong_count+(not correct)::int,
    current_streak=streak,max_streak=greatest(max_streak,streak),score=score+points,
    hp=case when solo_mode='survival' and not correct then greatest(0,hp-1) else hp end,
    wave=wave+case when solo_mode='survival' and correct and streak%3=0 then 1 else 0 end
    where id=s.id returning * into s;
  if s.solo_mode='survival' and s.hp>0 then
    if s.current_index>=cardinality(s.question_queue) then
      update public.solo_sessions set question_queue=question_queue || (
        select array_agg(id order by random()) from public.questions where quiz_set_id=s.quiz_set_id
      ) where id=s.id returning * into s;
    end if;
  elsif s.hp=0 or s.current_index>=s.total_questions then
    s := quiz_private.settle_solo(s,false);
  end if;
  result := quiz_private.solo_snapshot(s);
  -- The only answer index ever returned is for the step just committed.
  return (result-'question') || jsonb_build_object('is_correct',correct,'correct_index',q.correct_index,
    'earned_points',points,'next_question',result->'question');
end;
$$;

create function public.submit_solo_answer(p_session_id uuid,p_selected_index int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  step int;
begin
  select current_index into step from public.solo_sessions where id=p_session_id and user_id=auth.uid();
  if not found then raise exception 'solo_not_found'; end if;
  return public.submit_solo_answer(p_session_id,p_selected_index,step);
end;
$$;

revoke all on function quiz_private.solo_user(),quiz_private.check_solo_access(uuid),
  quiz_private.today_solo_xp(uuid),quiz_private.solo_snapshot(public.solo_sessions),
  quiz_private.lock_solo_session(uuid),quiz_private.settle_solo(public.solo_sessions,boolean),
  public.get_solo_catalog(),public.start_solo_session(uuid,text,boolean,uuid),
  public.get_solo_session_state(uuid),public.submit_solo_answer(uuid,int),
  public.submit_solo_answer(uuid,int,int),public.finish_solo_session_early(uuid),
  public.update_solo_mode_settings(boolean,int) from public,anon,authenticated;
grant execute on function public.get_solo_catalog(),public.start_solo_session(uuid,text,boolean,uuid),
  public.get_solo_session_state(uuid),public.submit_solo_answer(uuid,int),
  public.submit_solo_answer(uuid,int,int),public.finish_solo_session_early(uuid),
  public.update_solo_mode_settings(boolean,int) to authenticated;

notify pgrst,'reload schema';
commit;

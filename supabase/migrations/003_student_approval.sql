-- Eomssam-world. Run ONCE in SQL Editor after 004_gold_quest.sql.
-- The requested filename reuses the prefix of 003_results.sql.
begin;

alter table public.profiles
  add column student_code text,
  add column display_name text,
  add column class_name text,
  add column total_xp bigint not null default 0 check (total_xp >= 0),
  add column approval_status text not null default 'pending'
    check (approval_status in ('pending', 'approved', 'rejected')),
  add column privacy_agreed_at timestamptz,
  add column privacy_consent_version text,
  add column approved_at timestamptz,
  add column approved_by uuid references auth.users(id) on delete set null,
  add column rejection_reason text;

-- Preserve prior accounts, including guest sessions. Do not invent consent.
update public.profiles p set approval_status = 'approved', approved_at = now(),
  student_code = case when p.role = 'student' and u.is_anonymous is not true
    and lower(u.email) ~ '^[a-z0-9]{1,16}@student([.]eomssam)?[.]local$'
    then split_part(lower(u.email), '@', 1) end
  from auth.users u where p.id = u.id;
update public.profiles set class_name = substr(student_code,3,1) || '학년 ' ||
  substr(student_code,4,2)::int || '반' where student_code ~ '^[0-9]{7}$';
create unique index profiles_student_code_unique on public.profiles(student_code)
  where student_code is not null;
create index profiles_signup_list on public.profiles(created_at desc, id)
  where role = 'student' and student_code is not null;

create or replace function quiz_private.create_profile()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  code text := meta->>'student_code';
  label text := regexp_replace(meta->>'display_name', '[[:space:]]+', '', 'g');
  classroom text;
begin
  -- Only the Auth server sets is_anonymous and raw_app_meta_data.
  if new.is_anonymous then
    insert into public.profiles (id, approval_status) values (new.id, 'approved');
    return new;
  end if;
  -- A service-admin provisioned staff account still needs explicit SQL promotion.
  if new.raw_app_meta_data @> '{"staff_account":true}'::jsonb
      and new.email not ilike '%@student.local' and new.email not ilike '%@student.eomssam.local'
      and not (meta ? 'student_code') then
    insert into public.profiles (id) values (new.id);
    return new;
  end if;
  if (meta->'privacy_agreed') is distinct from 'true'::jsonb
    or (meta->>'privacy_consent_version') is distinct from 'v1' then
    raise exception 'privacy_required';
  end if;
  if jsonb_typeof(meta->'student_code') is distinct from 'string'
    or code !~ '^[0-9]{7}$' or lower(new.email) is distinct from code || '@student.eomssam.local' then
    raise exception 'invalid_student_code';
  end if;
  if jsonb_typeof(meta->'display_name') is distinct from 'string'
    or char_length(label) not between 2 and 10 or label ~ '[[:cntrl:]]' then
    raise exception 'invalid_student_name';
  end if;
  classroom := substr(code,3,1) || '학년 ' || substr(code,4,2)::int || '반';
  if (meta->>'class_name') is distinct from classroom then raise exception 'invalid_class'; end if;
  insert into public.profiles (id,role,student_code,display_name,class_name,approval_status,
    privacy_agreed_at,privacy_consent_version)
  values (new.id,'student',code,label,classroom,'pending',now(),meta->>'privacy_consent_version');
  return new;
end;
$$;

-- Email linking must not turn an approved guest into an unreviewed member.
create function quiz_private.protect_student_identity()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if (old.is_anonymous and new.is_anonymous is not true)
    or (old.email is distinct from new.email and
        (old.email ~* '@student([.]eomssam)?[.]local$' or new.email ~* '@student([.]eomssam)?[.]local$')) then
    raise exception 'student_identity_locked';
  end if;
  return new;
end;
$$;
create trigger protect_student_identity before update of is_anonymous,email on auth.users
  for each row execute function quiz_private.protect_student_identity();

-- A definer lookup avoids recursive RLS when checking the teacher's own row.
alter function quiz_private.is_teacher() security definer;
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
-- Retain 001's own_profile. Only enrolled student records are in the staff roster.
create policy teacher_student_roster on public.profiles for select to authenticated
  using (role = 'student' and student_code is not null and (select quiz_private.is_teacher()));

do $$
begin
  if not exists (select from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'profiles') then
    alter publication supabase_realtime add table public.profiles;
  end if;
end;
$$;

create function public.review_student_signup(p_student_id uuid, p_status text,
  p_rejection_reason text default null, p_corrected_name text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  label text := regexp_replace(p_corrected_name, '[[:space:]]+', '', 'g');
  reason text := nullif(btrim(p_rejection_reason), '');
begin
  if not quiz_private.is_teacher() then raise exception 'teacher_required'; end if;
  if p_status is null or p_status not in ('approved','rejected','pending') then
    raise exception 'invalid_review_status';
  end if;
  if label is not null and (char_length(label) not between 2 and 10 or label ~ '[[:cntrl:]]') then
    raise exception 'invalid_student_name';
  end if;
  if char_length(reason) > 300 then raise exception 'reason_too_long'; end if;

  update public.profiles p set
    display_name = coalesce(label, p.display_name),
    approval_status = p_status,
    approved_at = case when p_status = 'approved' then
      case when p.approval_status = 'approved' then p.approved_at else now() end end,
    approved_by = case when p_status = 'approved' then
      case when p.approval_status = 'approved' then p.approved_by else auth.uid() end end,
    rejection_reason = case when p_status = 'rejected' then reason end
  where p.id = p_student_id and p.role = 'student' and p.student_code is not null;
  if not found then raise exception 'student_not_found'; end if;
  if label is not null then
    update public.room_players rp set nickname = label
    from public.game_rooms r where rp.player_id = p_student_id and r.id = rp.room_id
      and r.status <> 'finished' and rp.kicked_at is null;
  end if;
end;
$$;

create function public.bulk_approve_students(p_student_ids uuid[])
returns int language plpgsql security definer set search_path = ''
as $$
declare
  approved int;
begin
  if not quiz_private.is_teacher() then raise exception 'teacher_required'; end if;
  if coalesce(cardinality(p_student_ids),0) = 0 or array_position(p_student_ids,null) is not null then
    raise exception 'invalid_student_list';
  end if;
  -- Lock in a consistent order. A concurrent rejection must never be overwritten.
  with targets as (
    select id from public.profiles where id = any(p_student_ids)
      and role = 'student' and student_code is not null and approval_status = 'pending'
    order by id for update
  )
  update public.profiles p set approval_status = 'approved', approved_at = now(),
    approved_by = auth.uid(), rejection_reason = null
  from targets t where p.id = t.id;
  get diagnostics approved = row_count;
  if approved <> (select count(distinct id) from unnest(p_student_ids) as ids(id)) then
    raise exception 'invalid_student_list';
  end if;
  return approved;
end;
$$;

-- Room SELECT policies, active questions, has_submitted and Gold Quest finish
-- already use is_player. This also cuts access after a mid-game revocation.
create or replace function quiz_private.is_player(p_room_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.room_players rp join public.profiles p on p.id = rp.player_id
    where rp.room_id = p_room_id and rp.player_id = auth.uid() and rp.kicked_at is null
      and p.role = 'student' and p.approval_status = 'approved'
  );
$$;

-- Serialize play mutations with a review of this account.
create function quiz_private.approved_player_name()
returns text language plpgsql security invoker set search_path = ''
as $$
declare
  profile public.profiles;
begin
  select * into profile from public.profiles where id = auth.uid() and role = 'student' for share;
  if not found then raise exception 'student_required'; end if;
  if profile.approval_status <> 'approved' then raise exception 'student_not_approved'; end if;
  return profile.display_name;
end;
$$;

-- Keep 002's enrollment checks and 004's scoring logic intact and private.
alter function public.join_room(text,text) set schema quiz_private;
create function public.join_room(p_pin text, p_nickname text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  label text := quiz_private.approved_player_name();
begin
  return quiz_private.join_room(p_pin, coalesce(label, p_nickname));
end;
$$;

create or replace function public.submit_answer(p_room_id uuid, p_question_id uuid, p_selected_index int)
returns table (is_correct boolean, points int, score int, streak int)
language plpgsql security definer set search_path = ''
as $$
begin
  perform quiz_private.approved_player_name();
  perform quiz_private.require_classic(p_room_id);
  return query select * from quiz_private.submit_answer(p_room_id,p_question_id,p_selected_index);
end;
$$;

create or replace function public.get_player_summary(p_room_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform quiz_private.require_classic(p_room_id);
  if not quiz_private.is_player(p_room_id) then raise exception 'not_a_player'; end if;
  return quiz_private.get_player_summary(p_room_id);
end;
$$;

-- All four gold player RPCs enter through this lock, even when resuming a chest.
alter function quiz_private.lock_gold_player(uuid,boolean) rename to lock_gold_room;
create function quiz_private.lock_gold_player(p_room_id uuid, p_resume boolean)
returns public.game_rooms language plpgsql security invoker set search_path = ''
as $$
begin
  perform quiz_private.approved_player_name();
  return quiz_private.lock_gold_room(p_room_id,p_resume);
end;
$$;

create function public.get_my_game_totals()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'classic_games', count(*) filter (where r.game_mode = 'classic'),
    'classic_points', coalesce(sum(rp.score) filter (where r.game_mode = 'classic'),0),
    'gold_games', count(*) filter (where r.game_mode = 'gold_quest'),
    'gold', coalesce(sum(rp.gold) filter (where r.game_mode = 'gold_quest'),0))
  from public.room_players rp join public.game_rooms r on r.id = rp.room_id
  where rp.player_id = auth.uid() and rp.kicked_at is null and r.status = 'finished'
  having exists (select from public.profiles where id = auth.uid() and role = 'student'
    and approval_status = 'approved' and student_code is not null);
$$;

revoke all on function quiz_private.create_profile(), quiz_private.protect_student_identity(),
  quiz_private.approved_player_name(), quiz_private.join_room(text,text),
  quiz_private.lock_gold_player(uuid,boolean), quiz_private.lock_gold_room(uuid,boolean)
  from public, anon, authenticated;
revoke all on function public.review_student_signup(uuid,text,text,text),
  public.bulk_approve_students(uuid[]), public.join_room(text,text), public.get_my_game_totals()
  from public, anon, authenticated;
grant execute on function public.review_student_signup(uuid,text,text,text),
  public.bulk_approve_students(uuid[]), public.join_room(text,text), public.get_my_game_totals()
  to authenticated;

commit;

-- Run once after 003_student_approval.sql. The other 004 file is Gold Quest.
begin;

alter table public.profiles
  add column must_change_password boolean not null default false,
  add column password_reset_at timestamptz,
  add column password_reset_by uuid references auth.users(id) on delete set null;

-- Auth and PostgREST have separate transactions. Reserve the student first,
-- then set the mandatory flag IN the transaction that changes the Auth password.
-- Never copy credentials or password hashes out of Auth.
create table quiz_private.student_password_state (
  student_id uuid primary key references public.profiles(id) on delete cascade,
  request_id uuid,
  requested_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz,
  applied_at timestamptz,
  changed_after_reset boolean not null default false
);
revoke all on quiz_private.student_password_state from public, anon, authenticated;

create function public.begin_student_password_reset(p_student_id uuid, p_teacher_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  request uuid := gen_random_uuid();
begin
  if not exists (select from public.profiles where id = p_teacher_id and role = 'teacher') then
    raise exception 'teacher_required';
  end if;
  if not exists (select from public.profiles where id = p_student_id
                 and role = 'student' and student_code is not null) then
    raise exception 'invalid_student';
  end if;

  -- A dropped Edge request must not block future resets indefinitely.
  insert into quiz_private.student_password_state as s
      (student_id, request_id, requested_by, expires_at)
    values (p_student_id, request, p_teacher_id, now() + interval '2 minutes')
    on conflict (student_id) do update set
      request_id = excluded.request_id, requested_by = excluded.requested_by,
      expires_at = excluded.expires_at, applied_at = null
    where s.request_id is null or s.expires_at <= now();
  if not found then raise exception 'reset_in_progress'; end if;
  return request;
end;
$$;

create function quiz_private.track_student_password_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  state quiz_private.student_password_state;
begin
  select * into state from quiz_private.student_password_state where student_id = new.id for update;
  if not found then return new; end if;

  if state.request_id is not null and state.expires_at > now() then
    -- Recheck both roles at the moment of the Auth write. Any failure rolls
    -- back the password too, even if the Edge worker loses its connection.
    if not exists (select from public.profiles where id = state.requested_by and role = 'teacher') then
      raise exception 'teacher_required';
    end if;
    update public.profiles set must_change_password = true,
      password_reset_at = now(), password_reset_by = state.requested_by
      where id = new.id and role = 'student' and student_code is not null and new.is_anonymous is not true;
    if not found then raise exception 'invalid_student'; end if;
    update quiz_private.student_password_state set applied_at = now(), changed_after_reset = false
      where student_id = new.id;
  else
    -- A second Auth password change is required before the student can clear
    -- the flag. Updating Auth metadata, refreshing a token or logging in won't do it.
    update quiz_private.student_password_state set changed_after_reset = true
      where student_id = new.id;
  end if;
  return new;
end;
$$;

create trigger track_student_password_change after update of encrypted_password on auth.users
  for each row when (old.encrypted_password is distinct from new.encrypted_password
                     and nullif(new.encrypted_password, '') is not null)
  execute function quiz_private.track_student_password_change();

create function public.finish_student_password_reset(p_student_id uuid, p_request_id uuid)
returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare
  result timestamptz;
begin
  update quiz_private.student_password_state
    set request_id = null, requested_by = null, expires_at = null
    where student_id = p_student_id and request_id = p_request_id
    returning applied_at into result;
  if not found then raise exception 'invalid_reset_request'; end if;
  -- A rejected Auth update releases the reservation and returns null.
  return result;
end;
$$;

create function public.clear_must_change_password()
returns void language plpgsql security definer set search_path = ''
as $$
declare
  student uuid := auth.uid();
begin
  if student is null then raise exception 'student_required'; end if;

  -- Consume only the current user's verified change. Repeating after a lost
  -- response is safe. The profile's approval, role and audit fields stay intact.
  delete from quiz_private.student_password_state
    where student_id = student and changed_after_reset
      and (request_id is null or expires_at <= now());
  if found then
    update public.profiles set must_change_password = false
      where id = student and role = 'student' and must_change_password;
  elsif exists (select from public.profiles where id = student and role = 'student' and must_change_password) then
    raise exception 'password_change_required';
  end if;
end;
$$;

revoke all on function public.begin_student_password_reset(uuid,uuid),
  public.finish_student_password_reset(uuid,uuid), quiz_private.track_student_password_change(),
  public.clear_must_change_password() from public, anon, authenticated;
grant execute on function public.begin_student_password_reset(uuid,uuid),
  public.finish_student_password_reset(uuid,uuid) to service_role;
grant execute on function public.clear_must_change_password() to authenticated;

-- Existing RLS and all game RPCs already share these two membership checks.
create or replace function quiz_private.is_player(p_room_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.room_players rp join public.profiles p on p.id = rp.player_id
    where rp.room_id = p_room_id and rp.player_id = auth.uid() and rp.kicked_at is null
      and p.role = 'student' and p.approval_status = 'approved' and not p.must_change_password
  );
$$;

create or replace function quiz_private.approved_player_name()
returns text language plpgsql security invoker set search_path = ''
as $$
declare
  profile public.profiles;
begin
  select * into profile from public.profiles where id = auth.uid() and role = 'student' for share;
  if not found then raise exception 'student_required'; end if;
  if profile.must_change_password then raise exception 'password_change_required'; end if;
  if profile.approval_status <> 'approved' then raise exception 'student_not_approved'; end if;
  return profile.display_name;
end;
$$;

commit;

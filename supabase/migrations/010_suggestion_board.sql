-- Apply once after 010_student_admin_read.sql. No board table is a Realtime feed.
begin;

create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('improvement','game_mode','bug','etc')),
  title text not null check (char_length(trim(title)) between 2 and 80),
  content text not null check (char_length(trim(content)) between 5 and 1000),
  status text not null default 'open' check (status in ('open','reviewing','planned','done','hidden')),
  is_hidden boolean not null default false,
  teacher_reply text,
  replied_at timestamptz,
  replied_by uuid references auth.users(id) on delete set null,
  upvotes_count int not null default 0 check (upvotes_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'hidden' or is_hidden)
);
create index suggestions_recent on public.suggestions (created_at desc, id);
create index suggestions_by_author on public.suggestions (author_id, created_at desc);
create index suggestions_unanswered on public.suggestions (id) where teacher_reply is null and not is_hidden;

create table public.suggestion_upvotes (
  suggestion_id uuid not null references public.suggestions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (suggestion_id, user_id)
);
create index suggestion_votes_by_user on public.suggestion_upvotes (user_id);

-- A deleted post must not reset the minute cooldown. Keep only the last
-- successful timestamp. The unique row also serializes concurrent attempts.
create table quiz_private.suggestion_cooldowns (
  author_id uuid primary key references auth.users(id) on delete cascade,
  posted_at timestamptz not null
);

alter table public.suggestions enable row level security;
alter table public.suggestion_upvotes enable row level security;
alter table quiz_private.suggestion_cooldowns enable row level security;
revoke all on public.suggestions, public.suggestion_upvotes, quiz_private.suggestion_cooldowns
  from public, anon, authenticated;

-- Refuse installation under a blanket publication, including FOR ALL TABLES.
do $$
begin
  if exists (select from pg_catalog.pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public'
      and tablename in ('suggestions','suggestion_upvotes')) then
    raise exception 'suggestions_must_not_be_published';
  end if;
end;
$$;

-- Keep the counter correct even when deleting an Auth account cascades its votes.
create function quiz_private.count_suggestion_vote()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op='INSERT' then
    update public.suggestions set upvotes_count=upvotes_count+1, updated_at=now()
      where id=new.suggestion_id;
  else
    update public.suggestions set upvotes_count=upvotes_count-1, updated_at=now()
      where id=old.suggestion_id;
  end if;
  return null;
end;
$$;
create trigger count_suggestion_vote after insert or delete on public.suggestion_upvotes
  for each row execute function quiz_private.count_suggestion_vote();

-- 005 also rejects anonymous quick joins and accounts awaiting a password change.
create function quiz_private.suggestion_member_is_teacher()
returns boolean language plpgsql stable set search_path = ''
as $$
begin
  if quiz_private.is_teacher() then return true; end if;
  perform quiz_private.explorer_student();
  return false;
end;
$$;

create function public.get_suggestions(
  p_category text default null, p_status text default null, p_only_mine boolean default false
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  teacher boolean := quiz_private.suggestion_member_is_teacher();
  viewer uuid := auth.uid();
begin
  -- JSON allowlist: no table row, user UUID or relationship for API embedding.
  -- Only the teacher branch appends roster attributes, never even null keys for students.
  return (
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'id', s.id, 'author_label', '익명의 탐험가', 'is_mine', s.author_id=viewer,
        'has_upvoted', v.user_id is not null,
        'category', s.category, 'title', s.title, 'content', s.content,
        'status', s.status, 'is_hidden', s.is_hidden,
        'teacher_reply', s.teacher_reply, 'replied_at', s.replied_at,
        'upvotes_count', s.upvotes_count, 'created_at', s.created_at
      ) || case when teacher then jsonb_build_object(
        'author_student_code', a.student_code, 'author_display_name', a.display_name,
        'author_class_name', a.class_name, 'author_avatar_id', a.avatar_id
      ) else '{}'::jsonb end order by s.created_at desc, s.id
    ), '[]'::jsonb)
    from public.suggestions s
    left join public.suggestion_upvotes v on v.suggestion_id=s.id and v.user_id=viewer
    left join public.profiles a on teacher and a.id=s.author_id
    where (teacher or not s.is_hidden or s.author_id=viewer)
      and (p_only_mine is not true or s.author_id=viewer)
      and (p_category is null or s.category=p_category)
      and (p_status is null or s.status=p_status or (p_status='hidden' and s.is_hidden))
  );
end;
$$;

create function public.create_suggestion(p_category text, p_title text, p_content text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
  post_id uuid;
  heading text := regexp_replace(p_title, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  body text := regexp_replace(p_content, '^[[:space:]]+|[[:space:]]+$', '', 'g');
begin
  perform quiz_private.suggestion_member_is_teacher();
  if p_category is null or p_category not in ('improvement','game_mode','bug','etc') then
    raise exception 'invalid_suggestion_category';
  end if;
  if heading is null or char_length(heading) not between 2 and 80 then
    raise exception 'invalid_suggestion_title';
  end if;
  if body is null or char_length(body) not between 5 and 1000 then
    raise exception 'invalid_suggestion_content';
  end if;

  insert into quiz_private.suggestion_cooldowns as c (author_id,posted_at) values (viewer,now())
    on conflict (author_id) do update set posted_at=excluded.posted_at
    where c.posted_at <= excluded.posted_at - interval '1 minute';
  if not found then raise exception '잠시 후 다시 작성해 주세요.'; end if;
  insert into public.suggestions(author_id,category,title,content)
    values(viewer,p_category,heading,body) returning id into post_id;
  return post_id;
end;
$$;

create function public.delete_my_suggestion(p_suggestion_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare teacher boolean := quiz_private.suggestion_member_is_teacher();
begin
  delete from public.suggestions where id=p_suggestion_id and
    (teacher or (author_id=auth.uid() and teacher_reply is null));
  if not found then raise exception 'suggestion_delete_denied'; end if;
end;
$$;

create function public.toggle_suggestion_upvote(p_suggestion_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
  voted boolean;
begin
  perform quiz_private.suggestion_member_is_teacher();
  -- Serialize votes, deletion and moderation of the same suggestion.
  perform 1 from public.suggestions where id=p_suggestion_id and not is_hidden for update;
  if not found then raise exception 'suggestion_unavailable'; end if;
  delete from public.suggestion_upvotes where suggestion_id=p_suggestion_id and user_id=viewer;
  voted := not found;
  if voted then
    insert into public.suggestion_upvotes(suggestion_id,user_id) values(p_suggestion_id, viewer);
  end if;
  return (select jsonb_build_object('upvoted', voted, 'upvotes_count', upvotes_count)
    from public.suggestions where id=p_suggestion_id);
end;
$$;

create function public.reply_to_suggestion(
  p_suggestion_id uuid, p_reply text, p_status text default null, p_is_hidden boolean default null
) returns void language plpgsql security definer set search_path = ''
as $$
declare
  reply text := nullif(regexp_replace(p_reply, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
begin
  if not quiz_private.is_teacher() then raise exception 'teacher_required'; end if;
  if p_status is not null and p_status not in ('open','reviewing','planned','done','hidden') then
    raise exception 'invalid_suggestion_status';
  end if;
  -- NULL is a moderation-only change. An explicit empty reply clears it.
  -- The hide switch preserves the workflow status and original reply time.
  update public.suggestions s set
    teacher_reply=case when p_reply is null then s.teacher_reply else reply end,
    replied_at=case when p_reply is null then s.replied_at else now() end,
    replied_by=case when p_reply is null then s.replied_by else auth.uid() end,
    status=case when p_status is not null then p_status
                when p_is_hidden=false and s.status='hidden' then 'open' else s.status end,
    is_hidden=case when p_status='hidden' then true else coalesce(p_is_hidden,s.is_hidden) end,
    updated_at=now()
  where s.id=p_suggestion_id;
  if not found then raise exception 'suggestion_unavailable'; end if;
end;
$$;

create function public.get_unanswered_suggestions_count()
returns int language plpgsql stable security definer set search_path = ''
as $$
begin
  if not quiz_private.is_teacher() then raise exception 'teacher_required'; end if;
  return (select count(*)::int from public.suggestions where teacher_reply is null and not is_hidden);
end;
$$;

revoke all on function quiz_private.count_suggestion_vote(), quiz_private.suggestion_member_is_teacher(),
  public.get_suggestions(text,text,boolean), public.create_suggestion(text,text,text),
  public.delete_my_suggestion(uuid), public.toggle_suggestion_upvote(uuid),
  public.reply_to_suggestion(uuid,text,text,boolean), public.get_unanswered_suggestions_count()
  from public, anon, authenticated;
grant execute on function public.get_suggestions(text,text,boolean), public.create_suggestion(text,text,text),
  public.delete_my_suggestion(uuid), public.toggle_suggestion_upvote(uuid),
  public.reply_to_suggestion(uuid,text,text,boolean), public.get_unanswered_suggestions_count()
  to authenticated;

notify pgrst, 'reload schema';
commit;

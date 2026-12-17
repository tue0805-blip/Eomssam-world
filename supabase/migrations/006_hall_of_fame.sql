-- Run once in the SQL Editor after 005_explorer_profile.sql.
begin;

create table public.platform_settings (
  id int primary key default 1 check (id = 1),
  hall_of_fame_enabled boolean not null default false,
  show_class_ranking boolean not null default true,
  show_grade_ranking boolean not null default true,
  show_guild_ranking boolean not null default true,
  mask_student_names boolean not null default false,
  ranking_top_limit int not null default 15 check (ranking_top_limit between 5 and 50),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.platform_settings (id) values (1) on conflict (id) do nothing;
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from public, anon, authenticated;
grant select on public.platform_settings to authenticated;
create policy read_platform_settings on public.platform_settings for select to authenticated using (true);
alter publication supabase_realtime add table public.platform_settings;

-- A patch changes only the clicked control. Concurrent teachers editing other
-- options cannot accidentally restore an older visibility or masking setting.
create function public.update_hall_of_fame_settings(
  p_hall_of_fame_enabled boolean default null,
  p_show_class_ranking boolean default null,
  p_show_grade_ranking boolean default null,
  p_show_guild_ranking boolean default null,
  p_mask_student_names boolean default null,
  p_ranking_top_limit int default null
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  cfg public.platform_settings;
begin
  if not quiz_private.is_teacher() then raise exception 'teacher_required'; end if;
  if p_ranking_top_limit not between 5 and 50 then raise exception 'invalid_ranking_limit'; end if;

  update public.platform_settings set
    hall_of_fame_enabled = coalesce(p_hall_of_fame_enabled, hall_of_fame_enabled),
    show_class_ranking = coalesce(p_show_class_ranking, show_class_ranking),
    show_grade_ranking = coalesce(p_show_grade_ranking, show_grade_ranking),
    show_guild_ranking = coalesce(p_show_guild_ranking, show_guild_ranking),
    mask_student_names = coalesce(p_mask_student_names, mask_student_names),
    ranking_top_limit = coalesce(p_ranking_top_limit, ranking_top_limit),
    updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond'),
    updated_by = auth.uid()
  where id = 1 returning * into strict cfg;
  return to_jsonb(cfg) - 'updated_by';
end;
$$;

-- The private projection is never exposed to PostgREST. Anonymous quick joins
-- also have an approved profile but are not registered members of a class.
create view quiz_private.hall_students as
select p.id, p.display_name, p.avatar_id, p.total_xp, p.total_correct, p.games_played,
  nullif(btrim(p.class_name), '') as class_name,
  case when p.student_code ~ '^[0-9]{7}$' then left(p.student_code, 3)
       else nullif(split_part(btrim(p.class_name), ' ', 1), '') end as grade_key
from public.profiles p join auth.users u on u.id = p.id
where p.role = 'student' and p.approval_status = 'approved' and u.is_anonymous is not true;
revoke all on quiz_private.hall_students from public, anon, authenticated;

create function public.get_hall_of_fame(
  p_scope text, p_grade_prefix text default null, p_class_name text default null
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  cfg public.platform_settings;
  teacher boolean := quiz_private.is_teacher();
  viewer uuid := auth.uid();
  grade text;
  classroom text;
  grades text[];
  classes text[];
  result jsonb;
  leaders jsonb;
  standing jsonb;
begin
  if p_scope is null or p_scope not in ('class','grade','guild') then
    raise exception 'invalid_ranking_scope';
  end if;
  if not teacher then
    -- Reuse 005's approval, anonymous-session and forced-password checks.
    perform quiz_private.explorer_student();
  end if;
  select * into strict cfg from public.platform_settings where id = 1;
  result := jsonb_build_object('settings', to_jsonb(cfg) - 'updated_by');
  if not teacher and not (cfg.hall_of_fame_enabled and
      case p_scope when 'class' then cfg.show_class_ranking
                   when 'grade' then cfg.show_grade_ranking
                   else cfg.show_guild_ranking end) then
    return result || jsonb_build_object('locked', true);
  end if;

  if teacher then
    grades := array(select distinct grade_key from quiz_private.hall_students
      where grade_key is not null order by grade_key);
    grade := coalesce(p_grade_prefix, (select min(grade_key) from quiz_private.hall_students
      where class_name = p_class_name), grades[1]);
    classes := array(select distinct class_name from quiz_private.hall_students
      where grade_key = grade and class_name is not null order by class_name);
    classroom := coalesce(p_class_name, classes[1]);
    result := result || jsonb_build_object('available_grades', grades, 'available_classes', classes,
      'grade_prefix', grade, 'class_name', classroom);
  else
    -- Ignore both client filters for students, even when they supply valid keys.
    select s.grade_key, s.class_name into strict grade, classroom
    from quiz_private.hall_students s where s.id = viewer;
  end if;
  result := result || jsonb_build_object('locked', false, 'is_teacher_preview', teacher, 'scope', p_scope);

  if p_scope = 'guild' then
    with guilds as (
      select class_name, count(*) as member_count, sum(total_xp) as total_xp,
        round(avg(total_xp)) as avg_xp,
        (array_agg(avatar_id order by total_xp desc, total_correct desc, games_played desc, id))[1] as top_avatar_id
      from quiz_private.hall_students
      where grade_key = grade and class_name is not null
      group by class_name
    ), ranked as (
      select *, dense_rank() over (order by avg_xp desc, total_xp desc) as rank,
        not teacher and coalesce(class_name = classroom, false) as is_my_class
      from guilds
    )
    select jsonb_agg(to_jsonb(r) order by r.rank, r.class_name) into leaders from ranked r;
    return result || jsonb_build_object('entries', coalesce(leaders, '[]'::jsonb));
  end if;

  -- Use ID only to order peers at the display cutoff. Ranking by ID inside
  -- dense_rank would prevent ties. GROUPS skips all peers for the XP gap.
  with cohort as (
    select id, avatar_id, class_name, total_xp, total_correct, games_played,
      coalesce(nullif(btrim(display_name), ''), '탐험가') as label
    from quiz_private.hall_students
    where grade_key = grade and (p_scope = 'grade' or class_name = classroom)
  ), ranked as (
    select id, dense_rank() over scoring as rank, count(*) over () as participants,
      coalesce(max(total_xp) over (scoring groups between 1 preceding and 1 preceding) - total_xp, 0) as gap,
      case when not cfg.mask_student_names then label
           when length(label) = 1 then '*'
           when length(label) = 2 then left(label, 1) || '*'
           else left(label, 1) || repeat('*', length(label) - 2) || right(label, 1) end as display_name,
      class_name, avatar_id, total_xp, games_played, id = viewer as is_me
    from cohort window scoring as (order by total_xp desc, total_correct desc, games_played desc)
  ), visible as (
    select * from ranked order by rank, id limit cfg.ranking_top_limit
  )
  select (select jsonb_agg(jsonb_build_object('rank', rank, 'display_name', display_name,
            'class_name', class_name, 'avatar_id', avatar_id, 'total_xp', total_xp,
            'games_played', games_played, 'is_me', is_me) order by rank, id) from visible),
         (select jsonb_build_object('rank', rank, 'total_participants', participants,
            'total_xp', total_xp, 'avatar_id', avatar_id, 'display_name', display_name,
            'xp_to_next_rank', gap) from ranked where is_me)
  into leaders, standing;
  return result || jsonb_build_object('entries', coalesce(leaders, '[]'::jsonb), 'my_standing', standing);
end;
$$;

revoke all on function public.update_hall_of_fame_settings(boolean,boolean,boolean,boolean,boolean,int),
  public.get_hall_of_fame(text,text,text) from public, anon, authenticated;
grant execute on function public.update_hall_of_fame_settings(boolean,boolean,boolean,boolean,boolean,int),
  public.get_hall_of_fame(text,text,text) to authenticated;

commit;

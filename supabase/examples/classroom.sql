-- Authentication → Users에서 본인이 만든 교사의 UID를 복사해 아래 값만 바꾼 후 한 번 실행하세요.
do $$
declare
  teacher_uid uuid := '00000000-0000-0000-0000-000000000000';
  quiz_id uuid;
begin
  if not exists (
    select from auth.users where id = teacher_uid
      and not is_anonymous and email is not null and email not ilike '%@student.local'
      and email not ilike '%@student.eomssam.local'
  ) then
    raise exception '인증 사용자 목록에서 교사 UID를 확인하세요.';
  end if;

  update public.profiles set role = 'teacher' where id = teacher_uid;
  if not found then
    raise exception '001_init.sql을 먼저 실행하세요.';
  end if;

  if exists (select from information_schema.columns where table_schema = 'public'
    and table_name = 'profiles' and column_name = 'approval_status') then
    update public.profiles set approval_status = 'approved', approved_at = now() where id = teacher_uid;
  end if;

  insert into public.quiz_sets (teacher_id, title)
    values (teacher_uid, '우주 탐험 퀴즈') returning id into quiz_id;

  insert into public.questions (quiz_set_id, position, prompt, options, correct_index, time_limit_seconds) values
    (quiz_id, 0, '지구의 유일한 자연 위성은?', array['태양','달','금성','화성'], 1, 20),
    (quiz_id, 1, '태양계에서 가장 큰 행성은?', array['지구','수성','목성','해왕성'], 2, 30),
    (quiz_id, 2, '태양은 스스로 빛을 내는 별이다.', array['맞아요','아니에요'], 0, 15);
end
$$;

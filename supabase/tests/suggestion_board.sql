-- Disposable database with 010_suggestion_board.sql installed. No data retained.
begin;
set local plpgsql.check_asserts=on;

do $test$
declare
  staff uuid := gen_random_uuid();
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  post uuid;
  own_post uuid;
  item jsonb;
  query text;
begin
  assert not exists (select from pg_publication_tables where pubname='supabase_realtime'
    and schemaname='public' and tablename in ('suggestions','suggestion_upvotes'));
  assert not has_function_privilege('anon','public.get_suggestions(text,text,boolean)','execute');
  assert not has_table_privilege('anon','public.suggestions','select,insert,update,delete');
  assert not has_table_privilege('authenticated','public.suggestions','select,insert,update,delete');
  assert not has_table_privilege('authenticated','public.suggestion_upvotes','select,insert,update,delete');
  assert not has_table_privilege('authenticated','quiz_private.suggestion_cooldowns','select,insert,update,delete');
  assert (select bool_and(relrowsecurity) from pg_class where oid in
    ('public.suggestions'::regclass, 'public.suggestion_upvotes'::regclass));

  insert into auth.users(id,email,raw_app_meta_data,is_anonymous)
    values(staff,staff::text||'@test.invalid','{"staff_account":true}',false);
  update public.profiles set role='teacher' where id=staff;
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (a,'9969801@student.eomssam.local','{"student_code":"9969801","display_name":"별연구원",
       "class_name":"6학년 98반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (b,'9969802@student.eomssam.local','{"student_code":"9969802","display_name":"달연구원",
       "class_name":"6학년 98반","privacy_agreed":true,"privacy_consent_version":"v1"}',false),
    (guest,null,'{}',true);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',guest::text,true);
  begin perform public.get_suggestions(); assert false;
    exception when raise_exception then assert sqlerrm='student_required'; end;
  perform set_config('request.jwt.claim.sub',a::text,true);
  begin perform public.create_suggestion('etc','제목','다섯글자다'); assert false;
    exception when raise_exception then assert sqlerrm='student_not_approved'; end;
  perform set_config('request.jwt.claim.sub',staff::text,true);
  perform public.review_student_signup(a,'approved');
  perform public.review_student_signup(b,'approved');
  reset role;
  update public.profiles set must_change_password=true where id=a;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',a::text,true);
  begin perform public.get_suggestions(); assert false;
    exception when raise_exception then assert sqlerrm='password_change_required'; end;
  reset role;
  update public.profiles set must_change_password=false where id=a;
  set local role authenticated;

  foreach query in array array['select * from public.suggestions','select * from public.suggestion_upvotes',
    'insert into public.suggestions default values', 'update public.suggestions set status=''done'' where false',
    'delete from public.suggestions where false', 'delete from public.suggestion_upvotes where false'] loop
    begin execute query; assert false; exception when insufficient_privilege then null; end;
  end loop;
  begin perform public.create_suggestion('bad','제목','다섯글자다'); assert false;
    exception when raise_exception then assert sqlerrm='invalid_suggestion_category'; end;
  begin perform public.create_suggestion('bug',E'\n 한 \t','다섯글자다'); assert false;
    exception when raise_exception then assert sqlerrm='invalid_suggestion_title'; end;
  begin perform public.create_suggestion('etc','제목', repeat('a',1001)); assert false;
    exception when raise_exception then assert sqlerrm='invalid_suggestion_content'; end;

  post := public.create_suggestion('game_mode','  우주 탐험  ',E'\n 함께 달에 가요. \t');
  item := public.get_suggestions('game_mode','open',true)->0;
  assert (item->>'id')::uuid=post and item @> '{"is_mine":true,"title":"우주 탐험","content":"함께 달에 가요."}';
  begin perform public.create_suggestion('etc','도배','두 번째 건의'); assert false;
    exception when raise_exception then assert sqlerrm='잠시 후 다시 작성해 주세요.'; end;
  perform set_config('request.jwt.claim.sub',b::text,true);
  item := public.get_suggestions()->0;
  assert item @> '{"author_label":"익명의 탐험가","is_mine":false,"has_upvoted":false}';
  assert item - array['id','author_label','is_mine','has_upvoted','category','title','content','status',
    'is_hidden','teacher_reply','replied_at','upvotes_count','created_at'] = '{}'::jsonb;
  assert item::text not like '%'||a::text||'%' and item::text !~ '9969801|별연구원|6학년 98반';
  assert public.get_suggestions(p_only_mine=>true)='[]'::jsonb;
  assert public.get_suggestions('bug')='[]'::jsonb;
  begin perform public.delete_my_suggestion(post); assert false;
    exception when raise_exception then assert sqlerrm='suggestion_delete_denied'; end;
  begin perform public.reply_to_suggestion(post,'무단 답변'); assert false;
    exception when raise_exception then assert sqlerrm='teacher_required'; end;
  begin perform public.get_unanswered_suggestions_count(); assert false;
    exception when raise_exception then assert sqlerrm='teacher_required'; end;
  assert public.toggle_suggestion_upvote(post)='{"upvoted":true,"upvotes_count":1}'::jsonb;
  assert public.get_suggestions()->0 @> '{"has_upvoted":true}';
  assert public.toggle_suggestion_upvote(post)='{"upvoted":false,"upvotes_count":0}'::jsonb;
  perform public.toggle_suggestion_upvote(post);
  own_post := public.create_suggestion('bug','사라질 글','화면이 멈춥니다.');
  perform public.delete_my_suggestion(own_post);
  begin perform public.create_suggestion('bug','재작성','화면이 멈춥니다.'); assert false;
    exception when raise_exception then assert sqlerrm='잠시 후 다시 작성해 주세요.'; end;

  perform set_config('request.jwt.claim.sub',staff::text,true);
  assert public.get_unanswered_suggestions_count()=1;
  assert public.get_suggestions()->0 @> '{"author_student_code":"9969801","author_display_name":"별연구원",
    "author_class_name":"6학년 98반","author_avatar_id":"alchemist","has_upvoted":false}';
  assert public.toggle_suggestion_upvote(post)='{"upvoted":true,"upvotes_count":2}'::jsonb;
  perform public.reply_to_suggestion(post,null,null,true);
  assert public.get_unanswered_suggestions_count()=0;
  assert public.get_suggestions(p_status=>'hidden')->0 @> '{"is_hidden":true,"status":"open"}';
  perform set_config('request.jwt.claim.sub',b::text,true);
  assert public.get_suggestions()='[]'::jsonb;
  assert public.get_suggestions(p_status=>'hidden')='[]'::jsonb;
  begin perform public.toggle_suggestion_upvote(post); assert false;
    exception when raise_exception then assert sqlerrm='suggestion_unavailable'; end;
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert public.get_suggestions()->0 @> '{"is_mine":true,"is_hidden":true}';

  perform set_config('request.jwt.claim.sub',staff::text,true);
  perform public.reply_to_suggestion(post,'좋아요!','reviewing');
  perform public.reply_to_suggestion(post,null,null,false);
  perform public.reply_to_suggestion(post,'다음 수업에서 만나요.','planned');
  perform set_config('request.jwt.claim.sub',a::text,true);
  item := public.get_suggestions(null,'planned')->0;
  assert item @> '{"teacher_reply":"다음 수업에서 만나요.","is_hidden":false}';
  assert item->>'replied_at' is not null and not (item ? 'replied_by');
  begin perform public.delete_my_suggestion(post); assert false;
    exception when raise_exception then assert sqlerrm='suggestion_delete_denied'; end;

  reset role;
  delete from auth.users where id=b;
  assert (select upvotes_count=1 from public.suggestions where id=post);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',staff::text,true);
  perform public.reply_to_suggestion(post,'','done');
  assert public.get_unanswered_suggestions_count()=1;
  perform public.reply_to_suggestion(post,'최종 답변','done');
  perform public.delete_my_suggestion(post);
  assert public.get_suggestions()='[]'::jsonb;
  own_post := public.create_suggestion('etc','교사 건의','선생님도 건의해요.');
  assert (public.get_suggestions()->0->>'id')::uuid=own_post;
  reset role;
  assert not exists(select from public.suggestion_upvotes where suggestion_id=post);
end;
$test$;
rollback;

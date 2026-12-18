-- Existing school installations can run this independently of earlier migrations.
-- BYPASSRLS alone does not grant SELECT. Both student admin functions read
-- only these columns through the server-side service role.
grant select (id, role, student_code, class_name, display_name)
  on table public.profiles to service_role;
notify pgrst, 'reload schema';

import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store, private',
}
const json = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers })

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

const duplicate = () => json(409, { error: 'duplicate_student_code', message: '이미 등록된 학번입니다.' })

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' })
  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (!token) return json(401, { error: 'unauthorized' })

  try {
    const url = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !anonKey || !serviceKey) return json(500, { error: 'missing_config' })

    const admin = createClient(url, serviceKey, { auth })
    const { data: { user: caller }, error: authError } = await admin.auth.getUser(token)
    if (authError || !caller) return json(401, { error: 'unauthorized' })
    const session = createClient(url, anonKey, { auth, global: { headers: { Authorization: 'Bearer ' + token } } })
    const { data: profile, error: roleError } = await session.from('profiles').select('role').eq('id', caller.id).maybeSingle()
    if (roleError) return json(500, { error: 'profile_unavailable' })
    if (profile?.role !== 'teacher') return json(403, { error: 'teacher_required' })

    const body = await request.json().catch(() => null)
    const studentId = body?.student_id
    const code = body?.new_student_code
    if (typeof studentId !== 'string' || !uuid.test(studentId)) return json(400, { error: 'invalid_student' })
    if (typeof code !== 'string' || !/^\d{7}$/.test(code)) return json(400, { error: 'invalid_student_code' })

    const readStudent = () => admin.from('profiles').select('role,student_code,class_name,display_name')
      .eq('id', studentId).maybeSingle()
    const { data: student, error: readError } = await readStudent()
    if (readError) return json(500, { error: 'profile_unavailable' })
    if (student?.role !== 'student' || !student.student_code) return json(400, { error: 'invalid_student' })
    if (student.student_code === code) return json(400, { error: 'same_student_code' })
    const grade = Number(code[2])
    const section = Number(code.slice(3, 5))
    if (grade < 1 || grade > 6 || section < 1 || section > 99) return json(400, { error: 'invalid_student_code' })
    const className = grade + '학년 ' + section + '반'
    const otherStudent = () => admin.from('profiles').select('id').eq('student_code', code).neq('id', studentId).maybeSingle()
    const { data: taken, error: lookupError } = await otherStudent()
    if (lookupError) return json(500, { error: 'profile_unavailable' })
    if (taken) return duplicate()

    const { data: { user }, error: userError } = await admin.auth.admin.getUserById(studentId)
    if (userError || !user?.email || user.is_anonymous) return json(400, { error: 'invalid_student' })

    // Only service_role can reserve an exact old -> new transition. A missing
    // migration, stale profile or concurrent change must stop before Auth.
    const { data: requestId, error: beginError } = await admin.rpc('begin_student_code_change', {
      p_student_id: studentId, p_teacher_id: caller.id, p_old_code: student.student_code, p_new_code: code,
    })
    if (beginError?.message === 'duplicate_student_code') return duplicate()
    if (beginError?.message === 'teacher_required') return json(403, { error: 'teacher_required' })
    if (beginError?.message === 'invalid_student') return json(400, { error: 'invalid_student' })
    if (beginError?.message === 'code_change_in_progress') return json(409, { error: 'code_change_in_progress' })
    if (beginError || !requestId) return json(500, { error: 'code_change_unavailable' })

    const email = code + '@student.eomssam.local'
    // protect_student_identity updates profiles in the email write transaction.
    // A DB error rolls back Auth, its metadata and the profile together.
    const { error: writeError } = await admin.auth.admin.updateUserById(studentId, {
      email, email_confirm: true, user_metadata: { ...user.user_metadata, student_code: code, class_name: className },
    })
    if (writeError) {
      // Releasing this request cannot undo a later change. Unknown outcomes
      // must never cause a second, unconditional write of an old email.
      await admin.rpc('cancel_student_code_change', { p_student_id: studentId, p_request_id: requestId })
      if (writeError.code === 'email_exists' || writeError.code === 'user_already_exists' ||
        writeError.status === 409 || /email.*(already|registered|exists)/i.test(writeError.message)) return duplicate()
      if ((await otherStudent()).data) return duplicate()
    }
    const { data: saved, error: verifyError } = await readStudent()
    if (verifyError || saved?.role !== 'student' || saved.student_code !== code || saved.class_name !== className) {
      return json(503, { error: 'code_change_unconfirmed' })
    }
    return json(200, {
      student_id: studentId, old_student_code: student.student_code, student_code: saved.student_code,
      class_name: saved.class_name, display_name: saved.display_name,
    })
  } catch {
    return json(503, { error: 'code_change_unconfirmed' })
  }
})

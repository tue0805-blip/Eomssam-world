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

function temporaryPassword(): string {
  // 32 symbols divide the 256 possible byte values evenly. No 0/O/o or 1/I/l.
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789'
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(10))
    const value = Array.from(bytes, byte => alphabet[byte % alphabet.length]).join('')
    if (/[a-z]/.test(value) && /\d/.test(value)) return value
  }
}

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

    // Keep the service client isolated from request-supplied headers.
    const supabaseAdmin = createClient(url, serviceKey, { auth })
    const { data: { user: caller }, error: authError } = await supabaseAdmin.auth.getUser(token)
    if (authError || !caller) return json(401, { error: 'unauthorized' })

    const callerClient = createClient(url, anonKey, {
      auth, global: { headers: { Authorization: 'Bearer ' + token } },
    })
    const { data: profile, error: roleError } = await callerClient.from('profiles')
      .select('role').eq('id', caller.id).maybeSingle()
    if (roleError) return json(500, { error: 'profile_unavailable' })
    if (profile?.role !== 'teacher') return json(403, { error: 'teacher_required' })

    const body = await request.json().catch(() => null)
    const studentId = body?.student_id
    if (typeof studentId !== 'string' || !uuid.test(studentId)) return json(400, { error: 'invalid_student' })

    const { data: student, error: lookupError } = await supabaseAdmin.from('profiles')
      .select('role,student_code,display_name,class_name').eq('id', studentId).maybeSingle()
    if (lookupError) return json(500, { error: 'profile_unavailable' })
    if (student?.role !== 'student' || !student.student_code) return json(400, { error: 'invalid_student' })

    // Fail before changing Auth if the migration is missing or another teacher
    // is already issuing a password for this student.
    const { data: requestId, error: beginError } = await supabaseAdmin.rpc('begin_student_password_reset', {
      p_student_id: studentId, p_teacher_id: caller.id,
    })
    if (beginError?.message === 'reset_in_progress') return json(409, { error: 'reset_in_progress' })
    if (beginError?.message === 'teacher_required') return json(403, { error: 'teacher_required' })
    if (beginError?.message === 'invalid_student') return json(400, { error: 'invalid_student' })
    if (beginError || !requestId) return json(500, { error: 'reset_unavailable' })

    const tempPassword = temporaryPassword()
    const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(studentId, {
      password: tempPassword,
    })

    // Don't release the lock early if Auth may still be processing a lost request.
    if (updateError && (!updateError.status || updateError.status >= 500)) {
      return json(503, { error: 'reset_unconfirmed' })
    }
    // The Auth trigger has already updated profiles in the password write's
    // transaction. Release the reservation and check the database timestamp.
    const { data: resetAt, error: finishError } = await supabaseAdmin.rpc('finish_student_password_reset', {
      p_student_id: studentId, p_request_id: requestId,
    })
    if (updateError) {
      return json(502, { error: updateError.code === 'weak_password' ? 'password_policy' : 'reset_failed' })
    }
    if (finishError || !resetAt) return json(503, { error: 'reset_unconfirmed' })

    return json(200, {
      student_code: student.student_code,
      display_name: student.display_name,
      class_name: student.class_name,
      temporary_password: tempPassword,
      reset_at: resetAt,
    })
  } catch {
    // Never send or log raw Auth/HTTP errors. They may contain credentials.
    return json(500, { error: 'reset_unconfirmed' })
  }
})

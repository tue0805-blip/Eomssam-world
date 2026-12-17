import { useEffect, useRef, useState } from 'react'
import { errorText, getClient } from './supabase'
import type { Profile } from './student'

const columns = 'id,role,student_code,display_name,class_name,avatar_id,approval_status,must_change_password,password_reset_at,privacy_agreed_at,rejection_reason,created_at'

async function readProfiles(id: string, roster: boolean, signal: AbortSignal): Promise<Profile[]> {
  const client = getClient()
  if (!roster) {
    const { data, error } = await client.from('profiles').select(columns).eq('id', id).abortSignal(signal).single()
    if (error) throw error
    return [data]
  }
  const rows: Profile[] = []
  // Stay below the PostgREST page cap and use a deterministic order for equal timestamps.
  const size = 500
  for (;;) {
    const { data, error } = await client.from('profiles').select(columns)
      .eq('role', 'student').not('student_code', 'is', null)
      .order('created_at', { ascending: false }).order('id')
      .range(rows.length, rows.length + size - 1).abortSignal(signal)
    if (error) throw error
    rows.push(...data)
    if (data.length < size) return [...new Map(rows.map(row => [row.id, row])).values()]
  }
}

type Snapshot = { id: string; rows?: Profile[]; error: string; loading: boolean }

export function useProfiles(id?: string, roster = false) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const reload = useRef<() => void>(() => {})
  useEffect(() => {
    if (!id) {
      setSnapshot(undefined)
      return
    }
    const client = getClient()
    const controller = new AbortController()
    const { signal } = controller
    let reading = false
    let queued = false
    let debounce = 0

    async function refresh() {
      if (signal.aborted || !id) return
      if (reading) { queued = true; return }
      reading = true
      setSnapshot(prev => ({ id, rows: prev?.id === id ? prev.rows : undefined, loading: true, error: '' }))
      try {
        const rows = await readProfiles(id, roster, signal)
        if (!signal.aborted) setSnapshot({ id, rows, error: '', loading: false })
      } catch (err) {
        if (!signal.aborted) setSnapshot(prev => ({ id, rows: prev?.rows, loading: false, error: errorText(err) }))
      } finally {
        reading = false
        if (queued) { queued = false; void refresh() }
      }
    }

    reload.current = refresh
    void refresh()
    const channel = client.channel((roster ? 'student-roster:' : 'my-profile:') + id)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'profiles', ...(roster ? {} : { filter: 'id=eq.' + id }),
      }, () => {
        // A bulk approval produces one change per student. Read the roster once per burst.
        window.clearTimeout(debounce)
        debounce = window.setTimeout(refresh, roster ? 140 : 0)
      })
      .subscribe(status => { if (status === 'SUBSCRIBED') void refresh() })
    const poll = window.setInterval(() => { if (!document.hidden) void refresh() }, 30000)
    window.addEventListener('online', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      controller.abort()
      window.clearInterval(poll)
      window.clearTimeout(debounce)
      window.removeEventListener('online', refresh)
      window.removeEventListener('focus', refresh)
      void client.removeChannel(channel)
    }
  }, [id, roster])

  const current = snapshot?.id === id ? snapshot : undefined
  return {
    rows: current?.rows, error: current?.error, loading: current?.loading,
    refresh: () => reload.current(),
  }
}

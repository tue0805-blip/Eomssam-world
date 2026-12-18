import { useCallback, useEffect, useRef, useState } from 'react'

type Read<T> = (signal: AbortSignal) => Promise<T>
type Snapshot<T> = { read: Read<T>; data?: T; error?: string; loading: boolean }

// The tables contain identities. Refresh only the RPC projection, never
// subscribe to raw row changes. Replace an in-flight read after a mutation.
export function useSuggestionQuery<T>(read: Read<T>, interval = 30000) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>()
  const current = useRef<AbortController | null>(null)

  const refresh = useCallback(async () => {
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    const timer = window.setTimeout(() => controller.abort(), 12000)
    setSnapshot(prev => ({ read, loading: true, data: prev?.read === read ? prev.data : undefined }))
    try {
      const data = await read(controller.signal)
      if (current.current === controller) setSnapshot({ read, loading: false, data })
    } catch (err) {
      if (current.current === controller) {
        const error = controller.signal.aborted ? '연결이 늦어지고 있어요. 다시 시도해 주세요.'
          : err instanceof Error ? err.message : '건의함을 불러오지 못했습니다.'
        setSnapshot({ read, loading: false, error })
      }
    } finally {
      window.clearTimeout(timer)
      if (current.current === controller) current.current = null
    }
  }, [read])

  useEffect(() => {
    void refresh()
    function resume() {
      if (!document.hidden && !current.current) void refresh()
    }
    const timer = window.setInterval(resume, interval)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('focus', resume)
    return () => {
      current.current?.abort()
      current.current = null
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('focus', resume)
    }
  }, [refresh, interval])

  const result = snapshot?.read === read ? snapshot : undefined
  return { data: result?.data, error: result?.error, loading: result?.loading ?? true, refresh }
}

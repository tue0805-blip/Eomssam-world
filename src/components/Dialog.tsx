import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export default function Dialog({ title, close, children }: {
  title: string; close: () => void; children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])

  return (
    <dialog ref={ref} aria-labelledby="dialog-title" className="panel modal" onCancel={event => { event.preventDefault(); close() }}
      onClick={e => { if (e.target === ref.current) close() }}>
      <div className="p-6 sm:p-8">
        <div className="flex items-center justify-between mb-6">
          <h2 id="dialog-title" className="text-2xl font-extrabold">{title}</h2>
          <button type="button" onClick={close} className="p-1" aria-label="닫기"><X /></button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

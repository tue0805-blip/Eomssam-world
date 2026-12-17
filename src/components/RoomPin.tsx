import { useState } from 'react'

// One native field keeps paste, autofill, selection and screen reader behavior intact.
export default function RoomPin({ value, onChange }: { value: string; onChange: (pin: string) => void }) {
  const [position, setPosition] = useState(0)
  return (
    <label className="block">
      방 PIN <small className="pin-hint">숫자 6자리</small>
      <span className="pin-boxes">
        <input type="text" aria-label="방 PIN 6자리" name="room-pin" inputMode="numeric"
          autoComplete="off" pattern="[0-9]{6}" title="숫자 6자리를 입력하세요" required
          value={value}
          onSelect={e => setPosition(e.currentTarget.selectionStart ?? 0)}
          onChange={e => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, 6)
            setPosition(digits.length)
            onChange(digits)
          }}
        />
        {Array.from({ length: 6 }, (_, i) => (
          <span aria-hidden="true" className={i === Math.min(position, 5) ? 'cursor' : ''} key={i}>
            {value[i] ?? <i />}
          </span>
        ))}
      </span>
    </label>
  )
}

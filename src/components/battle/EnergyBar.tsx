import { useEffect, useRef } from 'react'
import { PixelBolt } from '../pixel/PixelIcons'

export default function EnergyBar({ value, max, hit = false }: { value: number; max: number; hit?: boolean }) {
  const bar = useRef<HTMLDivElement>(null)
  const previous = useRef(value)
  useEffect(() => {
    if (value < previous.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      bar.current?.animate?.([{ backgroundColor: '#ff4d6d', filter: 'brightness(2)' }, { filter: 'none' }],
        { duration: 380, easing: 'steps(4)' })
    }
    previous.current = value
  }, [value])
  return <div className="energy" data-low={value === 1} data-hit={hit}>
    <div ref={bar} className="energy-track" role="meter" aria-label="에너지"
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <PixelBolt size={18} />
      {Array.from({ length: max }, (_, i) => <i key={i} data-charged={i < value} />)}
    </div>
    {value === 1 && <span className="energy-warn">LOW ENERGY</span>}
  </div>
}

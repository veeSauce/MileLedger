import { useEffect, useState } from 'react'

interface CountUpProps {
  value: number
  format: (value: number) => string
  duration?: number
}

export function CountUp({ value, format, duration = 1400 }: CountUpProps) {
  const [shown, setShown] = useState(0)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value)
      return
    }

    let frame = 0
    const start = performance.now()

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration)
      const eased = 1 - (1 - progress) ** 3
      setShown(progress < 1 ? value * eased : value)
      if (progress < 1) frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [duration, value])

  return <>{format(shown)}</>
}

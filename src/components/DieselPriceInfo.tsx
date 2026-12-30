import { useId, useState } from 'react'

const TIP = 'EIA 50 state national average'

export function DieselPriceInfo() {
  const tipId = useId()
  const [open, setOpen] = useState(false)

  return (
    <span className="diesel-info">
      <button
        type="button"
        className="diesel-info-btn"
        aria-label={TIP}
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        i
      </button>
      {open && (
        <span className="diesel-info-tip" id={tipId} role="tooltip">
          {TIP}
        </span>
      )}
    </span>
  )
}

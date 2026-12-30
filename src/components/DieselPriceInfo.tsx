import { useId, useState } from 'react'
import { useLanguage } from '../i18n'

export function DieselPriceInfo() {
  const { t } = useLanguage()
  const tipId = useId()
  const [open, setOpen] = useState(false)
  const tip = t('diesel.tip')

  return (
    <span className="diesel-info">
      <button
        type="button"
        className="diesel-info-btn"
        aria-label={tip}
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
          {tip}
        </span>
      )}
    </span>
  )
}

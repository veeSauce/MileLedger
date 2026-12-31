import { useState, type ReactNode } from 'react'

interface NumberFieldProps {
  label: string
  value: number
  onChange: (value: number) => void
  step?: string
  min?: number
  blankZero?: boolean
  accessory?: ReactNode
  notice?: ReactNode
}

export function NumberField({ label, value, onChange, step, min, blankZero, accessory, notice }: NumberFieldProps) {
  const display = blankZero && value === 0 ? '' : String(value)
  const [draft, setDraft] = useState(display)
  const [focused, setFocused] = useState(false)
  const shown = focused ? draft : display

  return (
    <label className="grid gap-1 text-sm font-semibold">
      <span className="diesel-label-row">
        {label}
        {accessory}
      </span>
      <input
        className="field"
        type="text"
        inputMode="decimal"
        step={step}
        min={min}
        value={shown}
        onFocus={() => {
          setFocused(true)
          setDraft(blankZero && value === 0 ? '' : String(value))
        }}
        onChange={(event) => {
          const next = event.target.value
          if (next !== '' && !/^-?\d*\.?\d*$/.test(next)) return
          setDraft(next)
          if (next === '' || next === '-' || next === '.' || next === '-.') {
            onChange(0)
            return
          }
          const parsed = Number(next)
          if (Number.isFinite(parsed)) onChange(parsed)
        }}
        onBlur={() => {
          setFocused(false)
          setDraft(String(value))
        }}
      />
      {notice}
    </label>
  )
}

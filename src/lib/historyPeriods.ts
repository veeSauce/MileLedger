const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function parseIsoDate(iso: string): Date {
  return new Date(`${iso}T12:00:00`)
}

export function monthKeyFromIso(iso: string): string {
  return iso.slice(0, 7)
}

export function currentMonthKey(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`
}

export function monthLabel(key: string): string {
  const [year, month] = key.split('-').map(Number)
  return `${MONTH_NAMES[(month || 1) - 1]} ${year}`
}

function validMonthKeys(tripDates: string[]): string[] {
  return tripDates.map(monthKeyFromIso).filter((key) => /^\d{4}-\d{2}$/.test(key))
}

export function defaultMonthKey(tripDates: string[], now = new Date()): string {
  const keys = validMonthKeys(tripDates)
  if (!keys.length) return currentMonthKey(now)
  return keys.reduce((latest, key) => (key > latest ? key : latest))
}

export function monthKeysForTrips(tripDates: string[], now = new Date()): string[] {
  const current = currentMonthKey(now)
  const keys = validMonthKeys(tripDates)
  let start = current
  let end = current
  if (keys.length) {
    const earliest = keys.reduce((value, key) => (key < value ? key : value))
    const latest = keys.reduce((value, key) => (key > value ? key : value))
    if (earliest < start) start = earliest
    if (latest > end) end = latest
  }
  const months: string[] = []
  let year = Number(start.slice(0, 4))
  let month = Number(start.slice(5, 7))
  const endYear = Number(end.slice(0, 4))
  const endMonth = Number(end.slice(5, 7))
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${pad(month)}`)
    month += 1
    if (month === 13) {
      month = 1
      year += 1
    }
  }
  return months.reverse()
}

export function weekStartIso(value: string | Date): string {
  const date = typeof value === 'string' ? parseIsoDate(value) : new Date(value)
  date.setHours(12, 0, 0, 0)
  const day = date.getDay()
  const offset = day === 0 ? -6 : 1 - day
  date.setDate(date.getDate() + offset)
  return toIsoDate(date)
}

export function weekEndIso(weekStart: string): string {
  const date = parseIsoDate(weekStart)
  date.setDate(date.getDate() + 6)
  return toIsoDate(date)
}

function shortMonthDay(date: Date, withYear: boolean): string {
  const label = `${SHORT_MONTHS[date.getMonth()]} ${date.getDate()}`
  return withYear ? `${label}, ${date.getFullYear()}` : label
}

export function weekLabel(weekStart: string): string {
  const start = parseIsoDate(weekStart)
  const end = parseIsoDate(weekEndIso(weekStart))
  if (start.getFullYear() === end.getFullYear()) {
    return `${shortMonthDay(start, false)} – ${shortMonthDay(end, false)}, ${end.getFullYear()}`
  }
  return `${shortMonthDay(start, true)} – ${shortMonthDay(end, true)}`
}

export function tripInWeek(tripDate: string, weekStart: string): boolean {
  return tripDate >= weekStart && tripDate <= weekEndIso(weekStart)
}

export function tripInMonth(tripDate: string, monthKey: string): boolean {
  return monthKeyFromIso(tripDate) === monthKey
}

function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso)
  date.setDate(date.getDate() + days)
  return toIsoDate(date)
}

export function defaultWeekStart(tripDates: string[], now = new Date()): string {
  const starts = tripDates.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)).map((date) => weekStartIso(date))
  if (!starts.length) return weekStartIso(now)
  return starts.reduce((latest, key) => (key > latest ? key : latest))
}

export function weekStartsForTrips(tripDates: string[], now = new Date()): string[] {
  const current = weekStartIso(now)
  const starts = tripDates.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)).map((date) => weekStartIso(date))
  let start = current
  let end = current
  if (starts.length) {
    const earliest = starts.reduce((value, key) => (key < value ? key : value))
    const latest = starts.reduce((value, key) => (key > value ? key : value))
    if (earliest < start) start = earliest
    if (latest > end) end = latest
  }
  const weeks: string[] = []
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 7)) {
    weeks.push(cursor)
  }
  return weeks.reverse()
}

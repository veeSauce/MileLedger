export interface BolWord {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
  confidence: number
}

export type AddressRole = 'origin' | 'destination' | 'excluded' | 'unknown'

export interface AddressCandidate {
  id: string
  text: string
  role: AddressRole
  header: string
  score: number
}

interface BolLine {
  text: string
  x: number
  y: number
}

const STREET =
  /\b\d{1,6}\s+[A-Za-z0-9.'#/-]+(?:\s+[A-Za-z0-9.'#/-]+){0,6}\s+(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|hwy|highway|pkwy|parkway|ct|court|cir|circle|pl|place|ter|terrace)\b\.?/i
const CITY_STATE_ZIP = /\b([A-Za-z][A-Za-z .'-]{1,40}),?\s+([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)\b/
const CITY_STATE = /\b([A-Za-z][A-Za-z .'-]{1,40}),\s*([A-Za-z]{2})\b/

const ORIGIN_HEADER = /\b(shipper|ship\s*from|origin|pickup|pick\s*up|consignor)\b/i
const DEST_HEADER = /\b(consignee|ship\s*to|destination|deliver(?:y)?(?:\s*to)?|sold\s*to)\b/i
const EXCLUDE_HEADER = /\b(bill\s*to|remit\s*to|third\s*party|broker|carrier)\b/i
const FROM_HEADER = /^(from)\s*:?\s*$/i
const TO_HEADER = /^(to)\s*:?\s*$/i
const US_STATES = new Set(
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(
    ' ',
  ),
)

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function splitColumns(words: BolWord[]): BolWord[][] {
  if (words.length < 8) return [words]
  const minX = Math.min(...words.map((word) => word.x0))
  const maxX = Math.max(...words.map((word) => word.x1))
  const width = Math.max(1, maxX - minX)
  const centers = words.map((word) => (word.x0 + word.x1) / 2).sort((a, b) => a - b)
  let bestGap = 0
  let splitAt = 0
  for (let i = 1; i < centers.length; i += 1) {
    const gap = centers[i] - centers[i - 1]
    const mid = (centers[i] + centers[i - 1]) / 2
    if (mid > minX + width * 0.32 && mid < minX + width * 0.68 && gap > bestGap) {
      bestGap = gap
      splitAt = mid
    }
  }
  if (bestGap < width * 0.08) return [words]
  const left = words.filter((word) => (word.x0 + word.x1) / 2 < splitAt)
  const right = words.filter((word) => (word.x0 + word.x1) / 2 >= splitAt)
  if (left.length < 4 || right.length < 4) return [words]
  return [left, right]
}

export function wordsToLines(words: BolWord[]): BolLine[] {
  const sorted = [...words].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)
  const groups: Array<{ y: number; words: BolWord[] }> = []
  for (const word of sorted) {
    const height = Math.max(8, word.y1 - word.y0)
    const line = groups.find((group) => Math.abs(group.y - word.y0) <= height * 0.7)
    if (line) {
      line.words.push(word)
      line.y = (line.y + word.y0) / 2
    } else {
      groups.push({ y: word.y0, words: [word] })
    }
  }
  return groups
    .map((group) => {
      const ordered = [...group.words].sort((a, b) => a.x0 - b.x0)
      return {
        text: clean(ordered.map((word) => word.text).join(' ')),
        x: ordered[0]?.x0 ?? 0,
        y: group.y,
      }
    })
    .filter((line) => line.text)
    .sort((a, b) => a.y - b.y)
}

function headerRole(text: string): { role: AddressRole; header: string } | null {
  const line = clean(text)
  if (EXCLUDE_HEADER.test(line)) return { role: 'excluded', header: line.match(EXCLUDE_HEADER)?.[0] ?? line }
  if (ORIGIN_HEADER.test(line)) return { role: 'origin', header: line.match(ORIGIN_HEADER)?.[0] ?? line }
  if (DEST_HEADER.test(line)) return { role: 'destination', header: line.match(DEST_HEADER)?.[0] ?? line }
  if (FROM_HEADER.test(line)) return { role: 'origin', header: 'FROM' }
  if (TO_HEADER.test(line)) return { role: 'destination', header: 'TO' }
  return null
}

function nearestHeader(lines: BolLine[], index: number): { role: AddressRole; header: string } {
  for (let i = index; i >= 0; i -= 1) {
    const found = headerRole(lines[i].text)
    if (found) return found
  }
  return { role: 'unknown', header: '' }
}

function addressFromLines(lines: BolLine[], index: number): string | null {
  const window = lines
    .slice(index, index + 3)
    .map((line) => line.text)
    .join(', ')
  const street = window.match(STREET)?.[0]
  const cityZip = window.match(CITY_STATE_ZIP)
  const cityState = window.match(CITY_STATE)
  if (street && cityZip && US_STATES.has(cityZip[2].toUpperCase())) {
    return clean(`${street}, ${cityZip[1]}, ${cityZip[2].toUpperCase()} ${cityZip[3]}`)
  }
  if (street && cityState && US_STATES.has(cityState[2].toUpperCase())) {
    return clean(`${street}, ${cityState[1]}, ${cityState[2].toUpperCase()}`)
  }
  if (cityZip && STREET.test(lines[index].text) === false && index > 0 && STREET.test(lines[index - 1].text)) {
    return null
  }
  if (!street && cityZip && US_STATES.has(cityZip[2].toUpperCase())) {
    return clean(`${cityZip[1]}, ${cityZip[2].toUpperCase()} ${cityZip[3]}`)
  }
  if (!street && cityState && US_STATES.has(cityState[2].toUpperCase()) && lines[index].text.length < 42) {
    return clean(`${cityState[1]}, ${cityState[2].toUpperCase()}`)
  }
  return null
}

export function extractAddressCandidates(words: BolWord[]): AddressCandidate[] {
  const candidates: AddressCandidate[] = []
  const seen = new Set<string>()
  for (const column of splitColumns(words)) {
    const lines = wordsToLines(column)
    for (let i = 0; i < lines.length; i += 1) {
      const text = addressFromLines(lines, i)
      if (!text) continue
      const key = text.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const header = nearestHeader(lines, i)
      const score =
        (header.role === 'origin' || header.role === 'destination' ? 5 : 0) +
        (STREET.test(text) ? 2 : 0) +
        (/\d{5}/.test(text) ? 1 : 0) -
        (header.role === 'excluded' ? 8 : 0)
      candidates.push({
        id: `addr-${candidates.length + 1}`,
        text,
        role: header.role,
        header: header.header,
        score,
      })
    }
  }
  return candidates.sort((a, b) => b.score - a.score)
}

function streetFirst(candidates: AddressCandidate[]): AddressCandidate[] {
  return [...candidates].sort((a, b) => Number(STREET.test(b.text)) - Number(STREET.test(a.text)) || b.score - a.score)
}

export function pickOriginDestination(candidates: AddressCandidate[]): { origin: string; destination: string } {
  const usable = streetFirst(candidates.filter((candidate) => candidate.role !== 'excluded'))
  const origin = usable.find((candidate) => candidate.role === 'origin')?.text ?? ''
  const destination =
    usable.find((candidate) => candidate.role === 'destination' && candidate.text !== origin)?.text ?? ''
  return { origin, destination }
}

export function extractGrossTripPrice(rawText: string): number | null {
  const text = String(rawText || '')
  const labeled = text.match(
    /(?:total\s*(?:carrier\s*)?(?:rate|pay|amount|charges?)|gross\s*(?:trip\s*)?(?:price|pay|rate)|line\s*haul(?:\s*rate)?|carrier\s*(?:pay|rate)|load\s*rate)\s*[:#-]?\s*\$?\s*((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{2})?)/i,
  )
  if (!labeled) return null
  const amount = Number(labeled[1].replace(/,/g, ''))
  return Number.isFinite(amount) && amount > 0 ? amount : null
}

export function linesFromPlainText(rawText: string): BolWord[] {
  return rawText
    .split(/\n+/)
    .map(clean)
    .filter(Boolean)
    .flatMap((line, index) =>
      line.split(' ').map((text, wordIndex) => ({
        text,
        x0: wordIndex * 12,
        y0: index * 22,
        x1: wordIndex * 12 + 10,
        y1: index * 22 + 16,
        confidence: 80,
      })),
    )
}

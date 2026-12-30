import assert from 'node:assert/strict'
import {
  dieselPriceForDate,
  isRecentTripDate,
  parseDieselCsv,
  parseEiaWeeklyHtml,
  parseHaulersDiesel,
  parseStates,
  regionsForStates,
} from './dieselPrice.mjs'

const rows = parseDieselCsv(`observation_date,GASDESW
2026-12-07,5.286
2026-12-14,5.015
2026-12-21,4.786
2026-12-28,4.708
`)

assert.equal(rows.length, 4)
assert.deepEqual(dieselPriceForDate(rows, '2026-12-15'), { date: '2026-12-14', price: 5.015 })
assert.deepEqual(dieselPriceForDate(rows, '2026-12-14'), { date: '2026-12-14', price: 5.015 })
assert.deepEqual(dieselPriceForDate(rows, '2026-12-30'), { date: '2026-12-28', price: 4.708 })
assert.deepEqual(dieselPriceForDate(rows, '2027-01-15'), { date: '2026-12-28', price: 4.708 })
assert.deepEqual(dieselPriceForDate(rows, '2026-12-01'), { date: '2026-12-07', price: 5.286 })

assert.deepEqual(parseStates('tx, OK, tx, zz1'), ['TX', 'OK'])
assert.deepEqual(regionsForStates(['TX', 'OK', 'CA']), ['3', '2', 'CA'])
assert.equal(isRecentTripDate('2026-12-30', '2026-12-30'), true)
assert.equal(isRecentTripDate('2026-12-23', '2026-12-30'), true)
assert.equal(isRecentTripDate('2026-12-22', '2026-12-30'), false)
assert.equal(isRecentTripDate('2027-01-02', '2026-12-30'), true)

const haulers = parseHaulersDiesel(`
<title>U.S. Diesel Prices Today: $4.77 Average (Dec. 29, 2026) — Haulers United</title>
<a data-st="TX" data-n="Texas" data-p="$4.27"></a>
<a data-st="OK" data-n="Oklahoma" data-p="$3.99"></a>
<a data-st="CA" data-n="California" data-p="$6.69"></a>
`)
assert.equal(haulers.national, 4.77)
assert.equal(haulers.effectiveDate, '2026-12-29')
assert.equal(haulers.prices.TX, 4.27)
assert.equal(haulers.prices.OK, 3.99)
assert.equal(haulers.prices.CA, 6.69)

const eia = parseEiaWeeklyHtml(`
<td>2026-Dec</td><td>12/21</td><td>6.293</td><td>12/28</td><td>6.306</td>
`)
assert.deepEqual(eia, [
  { date: '2026-12-21', price: 6.293 },
  { date: '2026-12-28', price: 6.306 },
])

console.log(JSON.stringify({ ok: true, rows: rows.length }))

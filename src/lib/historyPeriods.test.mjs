import assert from 'node:assert/strict'
import {
  defaultMonthKey,
  defaultWeekStart,
  monthKeysForTrips,
  monthLabel,
  tripInMonth,
  tripInWeek,
  weekLabel,
  weekStartIso,
  weekStartsForTrips,
} from './historyPeriods.ts'

const now = new Date('2026-12-30T12:00:00')

assert.equal(weekStartIso('2026-12-30'), '2026-12-28')
assert.equal(weekStartIso('2026-12-27'), '2026-12-21')
assert.equal(weekLabel('2026-12-28'), 'Dec 28, 2026 – Jan 3, 2027')
assert.equal(weekLabel('2026-12-21'), 'Dec 21 – Dec 27, 2026')
assert.equal(monthLabel('2026-12'), 'December 2026')

assert.equal(defaultMonthKey([], now), '2026-12')
assert.equal(defaultWeekStart([], now), '2026-12-28')
assert.deepEqual(monthKeysForTrips([], now), ['2026-12'])
assert.deepEqual(weekStartsForTrips([], now), ['2026-12-28'])

const tripDates = ['2026-11-10', '2026-12-22', '2026-12-30']
assert.equal(defaultMonthKey(tripDates, now), '2026-12')
assert.equal(defaultWeekStart(tripDates, now), '2026-12-28')
assert.deepEqual(monthKeysForTrips(tripDates, now), ['2026-12', '2026-11'])
assert.deepEqual(weekStartsForTrips(['2026-11-10', '2026-12-30'], now), [
  '2026-12-28',
  '2026-12-21',
  '2026-12-14',
  '2026-12-07',
  '2026-11-30',
  '2026-11-23',
  '2026-11-16',
  '2026-11-09',
])

assert.equal(tripInMonth('2026-12-22', '2026-12'), true)
assert.equal(tripInMonth('2026-11-10', '2026-12'), false)
assert.equal(tripInWeek('2026-12-30', '2026-12-28'), true)
assert.equal(tripInWeek('2026-12-22', '2026-12-28'), false)
assert.equal(tripInWeek('2026-12-22', '2026-12-21'), true)

assert.equal(defaultMonthKey(['2026-11-10'], now), '2026-11')
assert.equal(defaultWeekStart(['2026-12-22'], now), '2026-12-21')
assert.equal(defaultMonthKey(['2027-01-04'], now), '2027-01')
assert.deepEqual(monthKeysForTrips(['2027-01-04'], now), ['2027-01', '2026-12'])
assert.equal(defaultWeekStart(['2027-01-04'], now), '2027-01-04')

console.log(JSON.stringify({ ok: true, currentWeek: weekLabel(weekStartIso(now)) }))

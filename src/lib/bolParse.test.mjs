import assert from 'node:assert/strict'
import { extractGrossTripPrice } from './bolParse.ts'

assert.equal(extractGrossTripPrice('TOTAL RATE 2450'), 2450)
assert.equal(extractGrossTripPrice('Total Rate: $2,450.00'), 2450)
assert.equal(extractGrossTripPrice('Gross trip price 1800'), 1800)
assert.equal(extractGrossTripPrice('RATE CONFIRMATION PICKUP Chicago DELIVERY Dallas'), null)
assert.equal(extractGrossTripPrice(''), null)

console.log(JSON.stringify({ ok: true, gross: extractGrossTripPrice('TOTAL RATE 2450') }))

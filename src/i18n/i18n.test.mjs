import assert from 'node:assert/strict'
import { en } from './en.ts'
import { es } from './es.ts'
import { pa } from './pa.ts'
import { ru } from './ru.ts'
import { interpolate } from './translate.ts'

const englishKeys = Object.keys(en).sort()
assert.ok(englishKeys.length > 100, 'English dictionary should cover the app')

function placeholders(value) {
  return [...value.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((match) => match[1]).sort()
}

for (const [lang, dict] of [
  ['en', en],
  ['es', es],
  ['ru', ru],
  ['pa', pa],
]) {
  const keys = Object.keys(dict).sort()
  if (lang !== 'en') assert.deepEqual(keys, englishKeys, `${lang} keys must match English`)
  for (const key of englishKeys) {
    const source = en[key]
    const translated = dict[key]
    assert.equal(typeof translated, 'string', `${lang}.${key} must be a string`)
    assert.ok(translated.trim().length > 0, `${lang}.${key} must not be empty`)
    assert.equal(translated.includes('MileLedger'), false, `${lang}.${key} must use the ToraMile name`)
    if (source.includes('ToraMile')) {
      assert.equal(translated.includes('ToraMile'), true, `${lang}.${key} must keep the ToraMile name`)
    }
    assert.deepEqual(
      placeholders(translated),
      placeholders(source),
      `${lang}.${key} placeholders must match English`,
    )
  }
}

assert.equal(interpolate('History for {name}', { name: 'Elena Brooks' }), 'History for Elena Brooks')
assert.equal(interpolate('Keep {missing}', {}), 'Keep {missing}')

console.log(JSON.stringify({ ok: true, keys: englishKeys.length }))

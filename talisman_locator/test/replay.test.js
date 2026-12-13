import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chain, map, range, toPairs } from 'ramda'
import { historySamples, joinLatest, joinWindows, replay } from '../src/replay.js'
import { init } from '../src/particle.js'

import { config, spot } from './support/example.js'

// Samples of one spot's medians, one per scanner every 10 s, from t0 for n readings.
const samplesAt = (sp, t0, n) => chain(
  i => map(([key, value]) => ({ key, value, t: t0 + i * 10_000 }), toPairs(sp.medians)),
  range(0, n),
)

const opts = { evidence: 10 / 60 }
const run = replay({ config, opts, windowSeconds: 60, intervalSeconds: 10 })

test('historySamples reads the compressed history and sorts by time', () => {
  const s = historySamples({
    'sensor.talisman_distance_to_living_lamp': [{ s: '2.5', lu: 20 }, { s: 'unknown', lu: 30 }],
    'sensor.talisman_distance_to_studio_lamp': [{ s: '7', lc: 10, lu: 25 }],
  })
  assert.deepEqual(s, [
    { key: 'living_lamp', value: 2.5, t: 20000 },
    { key: 'studio_lamp', value: 7, t: 25000 },
    { key: 'living_lamp', value: null, t: 30000 },
  ])
  assert.deepEqual(historySamples(null), [])
})

test('a backfill at one spot ends on that floor with a small spread', () => {
  const sp = spot('Studio')
  const samples = samplesAt(sp, 0, 60)
  const out = run(samples, 0, 600_000, init(config, opts))
  const last = out.path.at(-1)
  assert.equal(out.path.length, 61)
  assert.equal(last.floor, '3F')
  assert.ok(Math.hypot(last.x - sp.truth[0], last.y - sp.truth[1]) < 1.5)
  assert.ok(last.spread < 1.2)
  // The window and the latest values are ready for the live ticks.
  assert.ok(out.window.length > 0 && out.window.every(s => s.t >= 600_000 - 60_000))
  assert.equal(out.latest.studio_lamp.value, sp.medians.studio_lamp)
})

test('a backfill follows a walk from one floor to another', () => {
  const a = spot('Studio') // 3F
  const b = spot('Hall') // 1F
  const samples = [...samplesAt(a, 0, 30), ...samplesAt(b, 300_000, 30)]
  const out = run(samples, 0, 600_000, init(config, opts))
  assert.equal(out.path[29].floor, '3F')
  assert.equal(out.path.at(-1).floor, '1F')
})

test('with no history the filter only predicts', () => {
  const out = run([], 0, 60_000, init(config, opts))
  assert.equal(out.path.length, 7)
  assert.deepEqual(out.window, [])
})

test('joinWindows keeps a shared sample once, joinLatest keeps the newer value', () => {
  const s1 = { key: 'a', value: 1, t: 1 }
  const s2 = { key: 'a', value: 2, t: 2 }
  assert.deepEqual(joinWindows([s1, s2], [s2, { key: 'b', value: 3, t: 0 }]), [{ key: 'b', value: 3, t: 0 }, s1, s2])
  assert.deepEqual(joinLatest({ a: { value: 1, t: 5 } }, { a: { value: 2, t: 3 }, b: { value: 4, t: 1 } }),
    { a: { value: 1, t: 5 }, b: { value: 4, t: 1 } })
})

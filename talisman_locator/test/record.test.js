import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addRecording, mediansOfHistory, missingRecordings, pruneRecordings } from '../src/record.js'
import { spotKey } from '../src/fit.js'

const t0 = Date.parse('2026-12-14T10:00:00Z')
const survey = { name: 'Living — couch', room: 'Living', truth: [7.5, 6, 0.6], window: ['2026-12-14T10:00:00Z', '2026-12-14T10:01:00Z'] }
const legacy = { name: 'Kitchen', room: 'Kitchen', truth: [10.5, 4, 4], window: ['2026-12-11T19:44:11Z', '2026-12-11T19:45:15Z'], medians: { a: 1 } }

test('missingRecordings asks for every device of a finished window that has no readings', () => {
  const m = missingRecordings([survey, legacy], ['talisman', 'watch'], {}, t0 + 120_000)
  assert.deepEqual(m.map(x => `${x.key.split('|')[0]}:${x.beacon}`), ['Living — couch:talisman', 'Living — couch:watch', 'Kitchen:watch'])
  assert.equal(m[0].start, t0)
  assert.equal(m[0].end, t0 + 60_000)
})

test('missingRecordings waits for the window to end and does not ask twice', () => {
  assert.deepEqual(missingRecordings([survey], ['talisman'], {}, t0 + 30_000), [])
  const asked = addRecording(addRecording({}, spotKey(survey), 'talisman', { a: 2 }), spotKey(survey), 'watch', null)
  assert.deepEqual(missingRecordings([survey], ['talisman', 'watch'], asked, t0 + 120_000), [])
})

test('mediansOfHistory takes the median per scanner inside the window', () => {
  const s = t0 / 1000
  const result = {
    'sensor.watch_distance_to_living_lamp': [{ s: '9', lu: s - 300 }, { s: '3', lu: s + 10 }, { s: '5', lu: s + 20 }, { s: '100', lu: s + 90 }],
    'sensor.watch_distance_to_lamp_switch': [{ s: 'unknown', lu: s + 5 }],
  }
  // The start state (9) counts from the start; 100 is after the window.
  assert.deepEqual(mediansOfHistory(result, t0, t0 + 60_000), { living_lamp: 5 })
  assert.equal(mediansOfHistory({}, t0, t0 + 60_000), null)
})

test('pruneRecordings forgets spots that are gone', () => {
  const r = addRecording({}, spotKey(survey), 'watch', { a: 1 })
  assert.deepEqual(pruneRecordings(r, [legacy]), {})
  assert.deepEqual(pruneRecordings(r, [survey]), r)
})

test('beacons: only the devices a spot lists are recorded and used', async () => {
  const { spotMedians } = await import('../src/fit.js')
  const spot = { name: 'S', room: 'Hall', truth: [1, 1, 1], window: ['2026-12-13T10:00:00Z', '2026-12-13T10:01:00Z'], beacons: ['talisman'] }
  const now = Date.parse('2026-12-13T11:00:00Z')
  const asks = missingRecordings([spot], ['talisman', 'phone'], {}, now)
  assert.deepEqual(asks.map(a => a.beacon), ['talisman'])
  const { spotKey } = await import('../src/fit.js')
  const recorded = { [spotKey(spot)]: { talisman: { a: 1 }, phone: { a: 2 } } }
  assert.deepEqual(spotMedians(recorded)('talisman')(spot), { a: 1 })
  assert.equal(spotMedians(recorded)('phone')(spot), null)
  // Without the key, every device is used.
  const { beacons, ...all } = spot
  assert.deepEqual(spotMedians(recorded)('phone')(all), { a: 2 })
})

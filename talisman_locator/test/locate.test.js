// Replay the labelled spots of the example house through its fitted calibration.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { map, reject } from 'ramda'
import { buildReadings, estimate, keyOfEntity } from '../src/locate.js'
import { identityCalibration } from '../src/calibration.js'

import { config, spots } from './support/example.js'

test('keyOfEntity strips the beacon prefix', () => {
  assert.equal(keyOfEntity('sensor.talisman_distance_to_studio_lamp'), 'studio_lamp')
  assert.equal(keyOfEntity('sensor.talisman_distance_to_shellyplus1_a1b2c3d4e5f6'), 'shellyplus1_a1b2c3d4e5f6')
})

test('buildReadings drops unknown scanners and calibrates the rest', () => {
  const r = buildReadings({ ...config, calibration: identityCalibration })({ studio_lamp: 2.4, nope: 1 })
  assert.equal(r.length, 1)
  assert.equal(r[0].floor, '3F')
  assert.equal(r[0].distance, 2.4)
})

test('no readings gives null', () => {
  assert.equal(estimate(config)({}), null)
})

test('one reading falls back to the nearest scanner', () => {
  const e = estimate(config)({ studio_lamp: 2.4 })
  assert.equal(e.floor, '3F')
  assert.equal(e.rms, null)
})

// By the window of the Living room, the Guest scanner upstairs is as near as
// the Living lamp, so the solver alone puts this spot upstairs. The particle
// filter gets it right (see particle.test.js).
const covered = reject(s => s.name === 'Living — window', spots)

test('every covered spot lands in the right room and floor', () => {
  const results = map(s => ({ want: s.room, got: estimate(config)(s.medians).room }), covered)
  assert.deepEqual(map(r => r.got, results), map(r => r.want, results))
})

test('every covered spot is within 2.5 m', () => {
  map(s => {
    const [x, y, z] = estimate(config)(s.medians).position
    const err = Math.hypot(x - s.truth[0], y - s.truth[1], z - s.truth[2])
    assert.ok(err < 2.5, `${s.name}: ${err.toFixed(2)} m`)
  }, covered)
})

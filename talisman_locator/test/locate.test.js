// Replay the labelled recordings through the shipped calibration.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { filter, map } from 'ramda'
import { buildReadings, estimate, keyOfEntity } from '../src/locate.js'
import { identityCalibration } from '../src/calibration.js'

const load = p => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'))
const { floors, rooms } = load('defaults/rooms.json')
const { scanners } = load('defaults/scanners.json')
const calibration = load('defaults/calibration.json')
const { spots } = load('calibration/spots.json')
const config = { floors, rooms, scanners, calibration, footprint: { min: [0, 0], max: [14, 7.2] } }

test('keyOfEntity strips the beacon prefix', () => {
  assert.equal(keyOfEntity('sensor.talisman_distance_to_lamp_switch'), 'lamp_switch')
  assert.equal(keyOfEntity('sensor.talisman_distance_to_shellyemminig4_d885acefcd70'), 'shellyemminig4_d885acefcd70')
})

test('buildReadings drops unknown scanners and calibrates the rest', () => {
  const r = buildReadings({ ...config, calibration: identityCalibration })({ lamp_switch: 2.4, nope: 1 })
  assert.equal(r.length, 1)
  assert.equal(r[0].floor, '3F')
  assert.equal(r[0].distance, 2.4)
})

test('no readings gives null', () => {
  assert.equal(estimate(config)({}), null)
})

test('one reading falls back to the nearest scanner', () => {
  const e = estimate(config)({ lamp_switch: 2.4 })
  assert.equal(e.floor, '3F')
  assert.equal(e.rms, null)
})

// The front of the house has no scanners yet, so the Foyer spot is expected to miss.
const covered = filter(s => s.room !== 'Foyer', spots)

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

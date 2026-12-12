import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { blendPosition, chooseRoom, matchFingerprint, mergeSpots } from '../src/fingerprint.js'

const { spots } = JSON.parse(readFileSync(new URL('../defaults/fingerprints.json', import.meta.url), 'utf8'))

test('a recorded spot matches itself at distance 0', () => {
  const foyer = spots.find(s => s.room === 'Foyer')
  const m = matchFingerprint(spots)(foyer.medians)
  assert.equal(m.room, 'Foyer')
  assert.equal(m.distance, 0)
})

test('live Foyer readings from 00:28 match the Foyer recording closely', () => {
  const live = {
    basement_switch: 18.478, guest_bath_fan: 12.589, dining_switch: 5.843, kitchen_switch: 12.589, deck_switch: 15.849,
    primary_bath_switch: 10.0, boudoir_switch_main: 11.659, boudoir_switch_ext2: 8.998, balcony_switch: 10.0, lamp_switch: 14.678,
  }
  const m = matchFingerprint(spots)(live)
  assert.equal(m.room, 'Foyer')
  assert.ok(m.distance < 1.2)
})

test('chooseRoom uses the fingerprint only for a close match', () => {
  const solved = { room: 'Study', floor: '2F' }
  assert.deepEqual(chooseRoom(1.2)(solved, { room: 'Foyer', floor: '2F', distance: 0.5 }), { room: 'Foyer', floor: '2F', source: 'fingerprint' })
  assert.deepEqual(chooseRoom(1.2)(solved, { room: 'Foyer', floor: '2F', distance: 2.5 }), { room: 'Study', floor: '2F', source: 'solver' })
  assert.deepEqual(chooseRoom(1.2)(solved, null), { room: 'Study', floor: '2F', source: 'solver' })
})

test('mergeSpots adds shipped spots the user file lacks, and keeps the user spot on a name clash', () => {
  const m = mergeSpots([{ name: 'a', room: 'X', at: [1, 2, 3] }, { name: 'b', room: 'Y' }], [{ name: 'a', room: 'Z' }])
  assert.deepEqual(m, [{ name: 'a', room: 'Z', at: [1, 2, 3] }, { name: 'b', room: 'Y' }])
})

test('blendPosition moves the position toward a close match only', () => {
  const est = { position: [0, 0, 0] }
  const at = [10, 4, 2]
  assert.deepEqual(blendPosition(1.2)(est, { at, floor: '1F', distance: 0 }, '1F').position, [10, 4, 2])
  assert.deepEqual(blendPosition(1.2)(est, { at, floor: '1F', distance: 0.6 }, '1F').position, [5, 2, 1])
  assert.deepEqual(blendPosition(1.2)(est, { at, floor: '1F', distance: 1.5 }, '1F').position, [0, 0, 0])
  assert.deepEqual(blendPosition(1.2)(est, { at, floor: '2F', distance: 0 }, '1F').position, [0, 0, 0])
  assert.deepEqual(blendPosition(1.2)(est, { floor: '1F', distance: 0 }, '1F').position, [0, 0, 0])
})

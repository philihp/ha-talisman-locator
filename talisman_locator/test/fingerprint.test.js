import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blendPosition, chooseRoom, matchFingerprint, mergeSpots } from '../src/fingerprint.js'

import { fingerprints as spots } from './support/example.js'

test('a recorded spot matches itself at distance 0', () => {
  const hall = spots.find(s => s.room === 'Hall')
  const m = matchFingerprint(spots)(hall.medians)
  assert.equal(m.room, 'Hall')
  assert.equal(m.distance, 0)
})

test('live readings near the Hall recording match it closely', () => {
  // The Hall readings, 10% further and 10% nearer in turn, one scanner not heard.
  const hall = spots.find(s => s.room === 'Hall')
  const [, ...heard] = Object.entries(hall.medians)
  const live = Object.fromEntries(heard.map(([k, v], i) => [k, v * (i % 2 ? 0.9 : 1.1)]))
  const m = matchFingerprint(spots)(live)
  assert.equal(m.room, 'Hall')
  assert.ok(m.distance < 1.2)
})

test('chooseRoom uses the fingerprint only for a close match', () => {
  const solved = { room: 'Office', floor: '2F' }
  assert.deepEqual(chooseRoom(1.2)(solved, { room: 'Hall', floor: '2F', distance: 0.5 }), { room: 'Hall', floor: '2F', source: 'fingerprint' })
  assert.deepEqual(chooseRoom(1.2)(solved, { room: 'Hall', floor: '2F', distance: 2.5 }), { room: 'Office', floor: '2F', source: 'solver' })
  assert.deepEqual(chooseRoom(1.2)(solved, null), { room: 'Office', floor: '2F', source: 'solver' })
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

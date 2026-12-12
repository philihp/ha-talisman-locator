import { test } from 'node:test'
import assert from 'node:assert/strict'
import { map, range } from 'ramda'
import { floorOf, norm, solve, sub } from '../src/solve.js'

// A 3-floor house, 6 m wide, 15 m deep, floors 3 m high.
// Scanners sit at switch height (1.2 m above each floor).
const anchors = [
  [2, 1, 1.2], [5, 13, 1.2], [1, 9, 1.2], [4, 6, 1.2], // 1F
  [3, 11, 4.2], [5, 14, 4.2], [1, 12, 4.2], [2, 2, 4.2], // 2F
  [1, 13, 7.2], [5, 12, 7.2], [3, 2, 7.2], // 3F
]
const bounds = { min: [0, 0, 0], max: [6, 15, 9] }
const floors = [
  { name: '1F', zMin: -Infinity, zMax: 3 },
  { name: '2F', zMin: 3, zMax: 6 },
  { name: '3F', zMin: 6, zMax: Infinity },
]

// Deterministic noise (mulberry32) so the tests do not flake.
const prng = seed => () => {
  let t = (seed += 0x6d2b79f5)
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const readingsFor = (truth, noise = () => 1) =>
  map(anchor => ({ anchor, distance: norm(sub(truth, anchor)) * noise() }), anchors)

const error = (a, b) => norm(sub(a, b))

test('finds the exact point from exact distances', () => {
  const truth = [3.5, 7.5, 4.0]
  const { position, rms } = solve({ readings: readingsFor(truth), bounds })
  assert.ok(error(position, truth) < 0.01, `error ${error(position, truth)}`)
  assert.ok(rms < 0.01)
})

test('with ±20 % distance noise: median error under 0.8 m, floor right 95 % of the time', () => {
  const rand = prng(42)
  const trials = map(() => {
    const floor = Math.floor(rand() * 3)
    const truth = [0.5 + 5 * rand(), 0.5 + 14 * rand(), floor * 3 + 0.8 + 1.2 * rand()]
    const { position } = solve({ readings: readingsFor(truth, () => 0.8 + 0.4 * rand()), bounds })
    return { err: error(position, truth), floorRight: floorOf(floors)(position) === floorOf(floors)(truth) }
  }, range(0, 300))
  const errors = trials.map(t => t.err).sort((a, b) => a - b)
  const median = errors[Math.floor(errors.length / 2)]
  const floorRate = trials.filter(t => t.floorRight).length / trials.length
  assert.ok(median < 0.8, `median ${median}`)
  assert.ok(floorRate >= 0.95, `floor rate ${floorRate}`)
})

test('keeps the position inside the house', () => {
  const { position } = solve({ readings: readingsFor([3, 7, 4], () => 3), bounds })
  map(i => assert.ok(position[i] >= bounds.min[i] && position[i] <= bounds.max[i]), range(0, 3))
})

test('returns null with fewer than 3 readings', () => {
  assert.equal(solve({ readings: readingsFor([3, 7, 4]).slice(0, 2), bounds }), null)
})

test('floorOf maps z to a floor', () => {
  assert.equal(floorOf(floors)([0, 0, 1]), '1F')
  assert.equal(floorOf(floors)([0, 0, 4.4]), '2F')
  assert.equal(floorOf(floors)([0, 0, 8]), '3F')
})

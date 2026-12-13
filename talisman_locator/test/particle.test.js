import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { all, filter, map, range, reduce, uniq } from 'ramda'
import {
  effectiveCount, init, isInside, logLikelihood, predict, resample, step, summary, uniforms, weigh, withParticles,
} from '../src/particle.js'
import { anchorOf, buildReadings, estimate } from '../src/locate.js'

const load = p => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'))
const { floors, rooms } = load('defaults/rooms.json')
const { scanners } = load('defaults/scanners.json')
const calibration = load('defaults/calibration.json')
const { spots } = load('calibration/spots.json')
const footprint = { min: [0, 0], max: [14, 7.2] }
const config = { floors, rooms, scanners, calibration, footprint }

// Exact distances from a true point to every placed scanner.
const readingsAt = ([x, y, z]) => map(
  s => ({ key: s.entity, anchor: anchorOf(floors)(s), distance: Math.hypot(x - s.x, y - s.y, z - anchorOf(floors)(s)[2]) }),
  filter(s => s.x != null, scanners),
)

const run = (n, dt, readings, opts = {}) => state =>
  reduce(s => step(config, opts)(dt, readings)(s), state, range(0, n))

const err2d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

test('uniforms are in [0, 1) and repeat for the same seed', () => {
  const [a, s1] = uniforms(42)(100)
  const [b] = uniforms(42)(100)
  assert.deepEqual(a, b)
  assert.ok(all(u => u >= 0 && u < 1, a))
  assert.ok(uniq(a).length > 95)
  // Two calls in a row give the same numbers as one long call.
  const [c] = uniforms(s1)(10)
  assert.deepEqual([...a, ...c], uniforms(42)(110)[0])
})

test('init puts every particle inside a room', () => {
  const { particles } = init(config, { count: 300 })
  assert.equal(particles.length, 300)
  assert.ok(all(isInside(rooms), particles))
  assert.ok(uniq(map(p => p.floor, particles)).length === 3)
})

test('predict never moves a particle out of the rooms', () => {
  const s = reduce(st => predict(config)(10)(st), init(config, { count: 200 }), range(0, 20))
  assert.ok(all(isInside(rooms), s.particles))
})

test('the same input gives the same output', () => {
  const r = readingsAt([3, 2, 1])
  assert.deepEqual(run(5, 10, r)(init(config)), run(5, 10, r)(init(config)))
})

test('resample copies the only particle with weight', () => {
  const ps = [{ floor: '1F', x: 0, y: 0 }, { floor: '1F', x: 1, y: 1 }, { floor: '1F', x: 2, y: 2 }]
  const [out] = resample(7)(ps, [0, 1, 0])
  assert.deepEqual(out, [ps[1], ps[1], ps[1]])
})

test('weigh gives the highest weight to the particle at the truth', () => {
  const truth = { floor: '2F', x: 10.5, y: 4 }
  const ps = [truth, { floor: '2F', x: 2, y: 2 }, { floor: '3F', x: 10.5, y: 4 }]
  const w = weigh(floors)(readingsAt([10.5, 4, 4]))(ps)
  assert.ok(w[0] > w[1] && w[0] > w[2])
  assert.ok(effectiveCount(w) < 1.5)
})

test('with exact distances the cloud closes on the truth', () => {
  const truth = [10.5, 4, 4] // Kitchen, 2F
  const s = summary(floors)(run(10, 10, readingsAt(truth))(init(config)))
  assert.equal(s.floor, '2F')
  assert.ok(err2d(s.position, truth) < 0.8, `error ${err2d(s.position, truth).toFixed(2)} m`)
  assert.ok(s.spread < 1)
})

test('a jump to another floor between two readings is followed', () => {
  const a = [10.5, 4, 4] // Kitchen, 2F
  const b = [3, 2, 1] // Garage, 1F
  const atA = run(10, 10, readingsAt(a))(init(config))
  const s = summary(floors)(run(4, 10, readingsAt(b))(atA))
  assert.equal(s.floor, '1F')
  assert.ok(err2d(s.position, b) < 1.5, `error ${err2d(s.position, b).toFixed(2)} m`)
})

test('with no readings the cloud only spreads out', () => {
  const near = run(10, 10, readingsAt([10.5, 4, 4]))(init(config))
  const later = step(config)(10, [])(near)
  assert.ok(summary(floors)(later).spread >= summary(floors)(near).spread)
})

// The front of the house has no scanners yet, so the Foyer spot is expected to miss.
const covered = filter(s => s.room !== 'Foyer', spots)

test('the recorded spots land on the right floor and within 2 m', () => {
  map(sp => {
    const readings = buildReadings(config)(sp.medians)
    // As in the add-on with the default options: 10 s ticks, 60 s window.
    const opts = { evidence: 10 / 60 }
    const cloud = summary(floors)(run(12, 10, readings, opts)(init(config, opts)))
    const est = withParticles(rooms)(estimate(config)(sp.medians), cloud)
    const e = Math.hypot(est.position[0] - sp.truth[0], est.position[1] - sp.truth[1])
    const want = Object.keys(floors).find(f => sp.truth[2] >= floors[f].floorZ && sp.truth[2] < floors[f].floorZ + 3)
    assert.equal(est.floor, want, sp.name)
    assert.ok(e < 2, `${sp.name}: ${e.toFixed(2)} m`)
  }, covered)
})

test('the floor of the nearest scanner gets a bonus', () => {
  const r = [
    { anchor: [5, 5, 1.2], distance: 2, floor: '1F' },
    { anchor: [5, 5, 4.2], distance: 3, floor: '2F' },
  ]
  const p = { x: 5, y: 3.5 }
  const plain = logLikelihood(floors, { nearestFloorBonus: 0 })(r)
  const bonus = logLikelihood(floors)(r)
  assert.equal(bonus({ ...p, floor: '1F' }) - plain({ ...p, floor: '1F' }), 1)
  assert.equal(bonus({ ...p, floor: '2F' }), plain({ ...p, floor: '2F' }))
})

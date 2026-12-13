// Particle filter for the beacon position.
//
// A particle is one guess { floor, x, y } of where the beacon is. A filter
// state is { particles, seed }. Each tick does three steps:
//   1. predict: move each particle at random. Most particles stay near
//      their spot (the beacon is usually still). Some take a long step, so
//      that a fast walk between two readings stays possible. A move that
//      leaves all the rooms of the floor is not done.
//   2. weigh: compare the distance from each particle to each scanner with
//      the calibrated distance that the scanner reports.
//   3. resample: draw a new set, so that good guesses are copied and bad
//      guesses go away. A small part is drawn again at random over the
//      house, so that the filter can recover when it is lost.
//
// All functions are pure. The random numbers come from a counter-based
// generator (mulberry32 on seed + k * step): the seed goes in and out with
// the particles, so the same input always gives the same output.
import {
  addIndex, countBy, filter, head, isEmpty, keys, map, maxBy, prop, range, reduce, scan, sum, tail,
} from 'ramda'
import { claimedRoom, inside, snapToRoom } from './geometry.js'

const mapIndexed = addIndex(map)

// --- random numbers ---
const STEP = 0x6D2B79F5

const mix = s => {
  const a = Math.imul(s ^ (s >>> 15), s | 1)
  const b = a ^ (a + Math.imul(a ^ (a >>> 7), a | 61))
  return ((b ^ (b >>> 14)) >>> 0) / 4294967296
}

// seed -> n -> [[u0 .. un-1] in [0, 1), next seed]
export const uniforms = seed => n => [
  map(k => mix((seed + Math.imul(k + 1, STEP)) >>> 0), range(0, n)),
  (seed + Math.imul(n, STEP)) >>> 0,
]

// Two uniforms -> one standard normal (Box-Muller).
const gauss = (u1, u2) => Math.sqrt(-2 * Math.log(Math.max(u1, 1e-12))) * Math.cos(2 * Math.PI * u2)

// --- settings ---
export const DEFAULTS = {
  count: 500,
  walkSpeed: 1.4, // m/s, the fast step
  stillSigma: 0.25, // m per tick, the small step
  moveShare: 0.2, // part of the particles that take the fast step
  floorShare: 0.05, // part of the fast particles that change floor
  randomShare: 0.02, // part drawn again at random at each resample
  height: 1.0, // m above the floor where the beacon usually is
  sigmaNear: 0.3, // log-distance error when the scanner reports too near
  sigmaFar: 0.6, // log-distance error when it reports too far (walls)
  evidence: 1, // exponent on the likelihood (< 1 when readings repeat)
  nearestFloorBonus: 1.0, // log-likelihood bonus on the floor of the nearest scanner
}

// --- the house ---
const roomsOn = (rooms, floor) => filter(r => r.floor === floor, rooms)

export const isInside = rooms => ({ floor, x, y }) =>
  roomsOn(rooms, floor).some(r => inside([x, y], r.poly))

// A uniform point in the footprint of a random floor, put into a room.
const randomParticle = (floors, rooms, footprint) => ([uf, ux, uy]) => {
  const names = keys(floors)
  const floor = names[Math.min(names.length - 1, Math.floor(uf * names.length))]
  const p = [
    footprint.min[0] + ux * (footprint.max[0] - footprint.min[0]),
    footprint.min[1] + uy * (footprint.max[1] - footprint.min[1]),
  ]
  const [x, y] = snapToRoom(rooms, floor, p).point
  return { floor, x, y }
}

const triples = us => map(i => us.slice(3 * i, 3 * i + 3), range(0, us.length / 3))

const randomParticles = ({ floors, rooms, footprint }) => seed => n => {
  const [us, next] = uniforms(seed)(3 * n)
  return [map(randomParticle(floors, rooms, footprint), triples(us)), next]
}

// config: { floors, rooms, footprint } -> { particles, seed }
export const init = (config, opts = {}, seed = 1) => {
  const { count } = { ...DEFAULTS, ...opts }
  const [particles, next] = randomParticles(config)(seed)(count)
  return { particles, seed: next }
}

// --- 1. predict ---
const adjacentFloor = floors => (floor, u) => {
  const order = keys(floors).sort((a, b) => floors[a].floorZ - floors[b].floorZ)
  const i = order.indexOf(floor)
  const j = u < 0.5 ? i - 1 : i + 1
  return order[j] ?? floor
}

// dt: seconds since the last tick
export const predict = ({ floors, rooms }, opts = {}) => dt => ({ particles, seed }) => {
  const o = { ...DEFAULTS, ...opts }
  const [us, next] = uniforms(seed)(6 * particles.length)
  const ok = isInside(rooms)
  const moved = mapIndexed((p, i) => {
    const [um, u1, u2, u3, uf, uw] = us.slice(6 * i, 6 * i + 6)
    const fast = um < o.moveShare
    const sigma = fast ? Math.max(o.stillSigma, o.walkSpeed * dt / 2) : o.stillSigma
    const floor = fast && uf < o.floorShare ? adjacentFloor(floors)(p.floor, uw) : p.floor
    const angle = 2 * Math.PI * u3
    const r = sigma * Math.abs(gauss(u1, u2))
    const q = { floor, x: p.x + r * Math.cos(angle), y: p.y + r * Math.sin(angle) }
    // A new floor puts the particle in the nearest room at the same x, y.
    const placed = floor === p.floor ? q : { floor, ...xyOf(snapToRoom(rooms, floor, [q.x, q.y]).point) }
    return ok(placed) ? placed : p
  }, particles)
  return { particles: moved, seed: next }
}

const xyOf = ([x, y]) => ({ x, y })

// --- 2. weigh ---
// One reading: { anchor: [x, y, z], distance } (calibrated metres).
// Log-likelihood of the readings for a particle. The error is in log
// distance, and a reading that is too far counts less than one that is
// too near, because walls and bodies make BLE read too far.
// Floors and ceilings make BLE read too far too, so the distances alone
// often cannot tell two floors apart. The floor of the nearest scanner
// is a good guess (the solver uses it), so particles on that floor get a
// small bonus.
const nearestFloor = readings => reduce(
  (a, r) => (a == null || r.distance < a.distance ? r : a), null, readings,
)?.floor

export const logLikelihood = (floors, opts = {}) => readings => {
  const o = { ...DEFAULTS, ...opts }
  const near = nearestFloor(readings)
  return p => (p.floor === near ? o.nearestFloorBonus : 0) + distanceTerm(floors, o)(readings)(p)
}

const distanceTerm = (floors, o) => readings => p => {
  const z = floors[p.floor].floorZ + o.height
  return sum(map(({ anchor, distance }) => {
    const r = Math.max(0.3, Math.hypot(p.x - anchor[0], p.y - anchor[1], z - anchor[2]))
    const e = Math.log(Math.max(distance, 0.1)) - Math.log(r)
    const s = e > 0 ? o.sigmaFar : o.sigmaNear
    return -(e * e) / (2 * s * s)
  }, readings))
}

// particles -> normalised weights (sum 1)
export const weigh = (floors, opts = {}) => readings => particles => {
  const { evidence } = { ...DEFAULTS, ...opts }
  const ll = logLikelihood(floors, opts)(readings)
  const ls = map(p => evidence * ll(p), particles)
  const top = reduce(Math.max, -Infinity, ls)
  const ws = map(l => Math.exp(l - top), ls)
  const total = sum(ws)
  return map(w => w / total, ws)
}

// --- 3. resample ---
// The first index i with cumulative[i] > u (binary search).
const search = (cumulative, u) => {
  const go = (lo, hi) => {
    if (lo >= hi) return lo
    const mid = (lo + hi) >> 1
    return cumulative[mid] > u ? go(lo, mid) : go(mid + 1, hi)
  }
  return Math.min(go(0, cumulative.length - 1), cumulative.length - 1)
}

// Systematic resampling: one random offset, n evenly spaced pointers.
export const resample = seed => (particles, weights) => {
  const n = particles.length
  const [[u0], next] = uniforms(seed)(1)
  const cumulative = tail(scan((a, w) => a + w, 0, weights))
  return [map(i => particles[search(cumulative, (i + u0) / n)], range(0, n)), next]
}

// Effective number of particles: n when all weights are equal, 1 when one
// particle has all the weight.
export const effectiveCount = weights => 1 / sum(map(w => w * w, weights))

// --- the full step ---
// config: { floors, rooms, footprint }, readings from locate.buildReadings.
// With no readings, the filter only predicts: the cloud spreads out.
export const step = (config, opts = {}) => (dt, readings) => state => {
  const o = { ...DEFAULTS, ...opts }
  const predicted = predict(config, o)(dt)(state)
  if (isEmpty(readings)) return predicted
  const weights = weigh(config.floors, o)(readings)(predicted.particles)
  const [kept, s1] = resample(predicted.seed)(predicted.particles, weights)
  const fresh = Math.round(o.randomShare * kept.length)
  const [randoms, s2] = randomParticles(config)(s1)(fresh)
  return { particles: [...kept.slice(fresh), ...randoms], seed: s2 }
}

// --- the estimate ---
// The floor with the most particles, the mean position on that floor, and
// the spread (root mean square distance from the mean) as a measure of how
// sure the filter is. share is the part of the particles on that floor.
export const summary = (floors, opts = {}) => ({ particles }) => {
  if (particles.length === 0) return null
  const counts = countBy(prop('floor'), particles)
  const floor = reduce(maxBy(f => counts[f]), head(keys(counts)), keys(counts))
  const on = filter(p => p.floor === floor, particles)
  const mx = sum(map(prop('x'), on)) / on.length
  const my = sum(map(prop('y'), on)) / on.length
  const spread = Math.sqrt(sum(map(p => (p.x - mx) ** 2 + (p.y - my) ** 2, on)) / on.length)
  return {
    floor,
    position: [mx, my, floors[floor].floorZ + ({ ...DEFAULTS, ...opts }).height],
    spread,
    share: on.length / particles.length,
  }
}

// Replace the floor, room and position of a solver estimate (from
// locate.estimate) with the particle summary. The mean of the particles
// can fall between two rooms (for example in an L-shaped floor), so it is
// put into the nearest room the same way as a solver position.
export const withParticles = rooms => (solved, cloud) => {
  if (!solved || !cloud) return solved
  const snap = snapToRoom(rooms, cloud.floor, [cloud.position[0], cloud.position[1]])
  const { point } = snap
  return {
    ...solved,
    floor: cloud.floor,
    room: claimedRoom(rooms, cloud.floor, point, snap.room),
    position: [point[0], point[1], cloud.position[2]],
    snapped: snap.snapped,
    spread: cloud.spread,
    floorShare: cloud.share,
    positionSource: 'particle',
  }
}

// Every k-th particle, for the map: about n of them.
export const sampleOf = n => ({ particles }) => {
  const k = Math.max(1, Math.floor(particles.length / n))
  return filter(p => p != null, map(i => particles[i * k], range(0, Math.min(n, particles.length))))
}

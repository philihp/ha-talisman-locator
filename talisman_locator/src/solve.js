// Weighted 3D trilateration with Levenberg–Marquardt.
// A reading is { anchor: [x, y, z], distance } in metres.
// All functions are pure.
import {
  addIndex, clamp, find, map, pipe, range, reduce, sum, zipWith,
} from 'ramda'

const mapIndexed = addIndex(map)

// --- vector and matrix helpers ---
export const add = zipWith((a, b) => a + b)
export const sub = zipWith((a, b) => a - b)
export const scale = k => map(x => x * k)
export const dot = pipe(zipWith((a, b) => a * b), sum)
export const norm = v => Math.sqrt(dot(v, v))

const outer = (u, v) => map(ui => map(vj => ui * vj, v), u)
const addMatrix = zipWith(add)
const scaleMatrix = k => map(scale(k))
const zero3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]

const det3 = ([[a, b, c], [d, e, f], [g, h, i]]) =>
  a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)

const replaceColumn = (k, v) => mapIndexed((row, i) => mapIndexed((x, j) => (j === k ? v[i] : x), row))

// Cramer's rule. Returns null for a singular matrix.
export const solve3 = (m, v) => {
  const d = det3(m)
  return Math.abs(d) < 1e-12 ? null : map(k => det3(replaceColumn(k, v)(m)) / d, [0, 1, 2])
}

// --- model ---
// BLE distance error grows with distance, so near anchors count more.
export const weightOf = ({ distance }) => 1 / Math.max(distance, 0.5) ** 2

const residual = p => ({ anchor, distance }) => norm(sub(p, anchor)) - distance

export const cost = readings => p =>
  sum(map(r => weightOf(r) * residual(p)(r) ** 2, readings))

const jacobianRow = p => ({ anchor }) => {
  const d = sub(p, anchor)
  return scale(1 / Math.max(norm(d), 1e-6))(d)
}

// J^T W J and J^T W r
const normalEquations = readings => p => ({
  a: reduce(addMatrix, zero3, map(r => {
    const j = jacobianRow(p)(r)
    return scaleMatrix(weightOf(r))(outer(j, j))
  }, readings)),
  g: reduce(add, [0, 0, 0], map(r =>
    scale(weightOf(r) * residual(p)(r))(jacobianRow(p)(r)), readings)),
})

export const clampPoint = ({ min, max }) => mapIndexed((x, i) => clamp(min[i], max[i], x))

const damp = lambda => mapIndexed((row, i) =>
  mapIndexed((x, j) => (i === j ? x * (1 + lambda) + 1e-9 : x), row))

const lmStep = (readings, bounds) => ({ p, lambda }) => {
  const { a, g } = normalEquations(readings)(p)
  const step = solve3(damp(lambda)(a), scale(-1)(g))
  const candidate = step && clampPoint(bounds)(add(p, step))
  return candidate && cost(readings)(candidate) < cost(readings)(p)
    ? { p: candidate, lambda: lambda / 3 }
    : { p, lambda: lambda * 3 }
}

// Start at the weighted centroid of the anchors.
export const initialGuess = readings => {
  const w = map(weightOf, readings)
  return scale(1 / sum(w))(reduce(add, [0, 0, 0], zipWith((r, k) => scale(k)(r.anchor), readings, w)))
}

const rms = readings => p =>
  Math.sqrt(sum(map(r => residual(p)(r) ** 2, readings)) / readings.length)

// Returns { position, rms, anchors } or null when there are fewer than 3 readings.
export const solve = ({ readings, bounds, initial, iterations = 60 }) =>
  readings.length < 3
    ? null
    : pipe(
      start => reduce(lmStep(readings, bounds), { p: start, lambda: 1e-2 }, range(0, iterations)),
      ({ p }) => ({ position: p, rms: rms(readings)(p), anchors: readings.length }),
    )(clampPoint(bounds)(initial ?? initialGuess(readings)))

// floors: [{ name, zMin, zMax }]
export const floorOf = floors => ([, , z]) =>
  find(({ zMin, zMax }) => z >= zMin && z < zMax, floors)?.name ?? null

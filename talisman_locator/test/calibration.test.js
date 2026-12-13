import { test } from 'node:test'
import assert from 'node:assert/strict'
import { map } from 'ramda'
import { applyCalibration, fitPerScanner, fitPower } from '../src/calibration.js'

test('fitPower recovers a and b from exact data', () => {
  const pairs = map(r => ({ reported: r, actual: 1.5 * r ** 0.6 }), [1, 2, 4, 8, 16])
  const { a, b } = fitPower(pairs)
  assert.ok(Math.abs(a - 1.5) < 1e-9)
  assert.ok(Math.abs(b - 0.6) < 1e-9)
})

test('per-scanner offsets point the right way and shrink', () => {
  const loud = map(r => ({ key: 'loud', reported: r, actual: 2 * r ** 0.5 }), [2, 4, 8, 16])
  const quiet = map(r => ({ key: 'quiet', reported: r, actual: 1 * r ** 0.5 }), [2, 4, 8, 16])
  const cal = fitPerScanner([...loud, ...quiet])
  assert.ok(cal.offsets.loud > 0)
  assert.ok(cal.offsets.quiet < 0)
  // Shrinkage: the offset is smaller than the full log ratio (ln 2 / 2).
  assert.ok(cal.offsets.loud < Math.log(2) / 2)
  const f = applyCalibration(cal)
  assert.ok(f('loud', 4) > f('quiet', 4))
  assert.ok(Math.abs(f('unknown', 4) - cal.a * 4 ** cal.b) < 1e-9)
})

test('fitDevice finds a device that reads 2x too far, and shrinks with few samples', async () => {
  const { fitDevice } = await import('../src/calibration.js')
  const reference = { a: 1, b: 1, offsets: { s1: 0.1 } }
  // True distance = half of what this device reports (a weaker sender).
  const pairs = n => Array.from({ length: n }, (_, i) => ({ key: i % 2 ? 's1' : 's2', reported: 2 * (1 + i), actual: (1 + i) * Math.exp(i % 2 ? 0.1 : 0) }))
  const many = fitDevice(reference, pairs(200))
  const f = applyCalibration(many)
  assert.ok(Math.abs(f('s2', 8) - 4) < 0.1, `s2: ${f('s2', 8)}`)
  assert.ok(Math.abs(f('s1', 8) - 4 * Math.exp(0.1)) < 0.15, `s1: ${f('s1', 8)}`)
  const few = fitDevice(reference, pairs(2))
  assert.ok(few.a < 1 && few.a > many.a, `few.a ${few.a}, many.a ${many.a}`)
  assert.deepEqual(fitDevice(reference, []), reference)
})

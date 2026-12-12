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

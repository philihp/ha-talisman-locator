// Distance calibration. Bermuda's distances are biased and the bias changes
// per scanner, so: true = a * reported^b * exp(offset[scanner]).
// a and b are fitted in log space over all labelled readings; each scanner's
// offset is its mean log residual, shrunk toward 0 when it has few samples.
import { add, groupBy, map, mapObjIndexed, mergeWith, prop, sum, zipWith } from 'ramda'

const mean = xs => sum(xs) / xs.length

// pairs: [{ key, reported, actual }] -> { a, b }
export const fitPower = pairs => {
  const xs = map(({ reported }) => Math.log(reported), pairs)
  const ys = map(({ actual }) => Math.log(actual), pairs)
  const mx = mean(xs)
  const my = mean(ys)
  const b = sum(zipWith((x, y) => (x - mx) * (y - my), xs, ys))
    / sum(map(x => (x - mx) ** 2, xs))
  return { a: Math.exp(my - b * mx), b }
}

export const fitPerScanner = (pairs, shrink = 2) => {
  const { a, b } = fitPower(pairs)
  const resid = ({ reported, actual }) => Math.log(actual) - Math.log(a * reported ** b)
  const offsets = mapObjIndexed(ps => sum(map(resid, ps)) / (ps.length + shrink), groupBy(prop('key'), pairs))
  return { a, b, offsets }
}

// calibration -> (key, reported) -> metres
export const applyCalibration = ({ a, b, offsets = {} }) => (key, d) =>
  a * d ** b * Math.exp(offsets[key] ?? 0)

export const identityCalibration = { a: 1, b: 1, offsets: {} }

// A calibration for another device, fitted relative to the reference
// device. Each device sends at its own power and is carried in its own way
// (a beacon on a keyring, a watch on a wrist, a phone in a pocket), so its
// reported distances are off by a factor. In log space that is one level
// offset for the device, plus small per-scanner offsets on top (the antenna
// of one scanner can suit one device better). Both shrink toward 0 when there
// are few samples, so a device with no recorded spots gets the reference
// calibration, and one spot moves it only part of the way.
// pairs: [{ key, reported, actual }] of this device.
export const fitDevice = (reference, pairs, { levelShrink = 2, scannerShrink = 4 } = {}) => {
  if (pairs.length === 0) return reference
  const ref = applyCalibration(reference)
  const resid = ({ key, reported, actual }) => Math.log(actual) - Math.log(ref(key, reported))
  const level = sum(map(resid, pairs)) / (pairs.length + levelShrink)
  const extra = mapObjIndexed(
    ps => sum(map(p => resid(p) - level, ps)) / (ps.length + scannerShrink),
    groupBy(prop('key'), pairs),
  )
  return {
    a: reference.a * Math.exp(level),
    b: reference.b,
    offsets: mergeWith(add, reference.offsets ?? {}, extra),
  }
}

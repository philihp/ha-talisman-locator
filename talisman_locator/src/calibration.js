// Distance calibration. Bermuda's distances are biased and the bias changes
// per scanner, so: true = a * reported^b * exp(offset[scanner]).
// a and b are fitted in log space over all labelled readings; each scanner's
// offset is its mean log residual, shrunk toward 0 when it has few samples.
import { groupBy, map, mapObjIndexed, prop, sum, zipWith } from 'ramda'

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

// A sliding window of distance samples. A sample is { key, value, t } where
// key names the scanner, value is metres (or null when the scanner lost the
// beacon) and t is milliseconds since the epoch. All functions are pure.
import { filter, groupBy, identity, isNil, map, pipe, prop, reject, sortBy } from 'ramda'

export const addSample = sample => window => [...window, sample]

export const prune = (now, seconds) => filter(({ t }) => t >= now - seconds * 1000)

export const median = pipe(
  sortBy(identity),
  s => (s.length === 0 ? null : (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2),
)

// { key: median metres } for each scanner with at least one number in the window.
export const medians = pipe(
  reject(({ value }) => isNil(value) || !Number.isFinite(value)),
  groupBy(prop('key')),
  map(pipe(map(prop('value')), median)),
)

// HA sends no state_changed event when a value repeats, so a scanner that
// reports the same distance for longer than the window would drop out.
// Keep the latest value per scanner and use it when the window has none.
export const updateLatest = ({ key, value }) => latest => ({ ...latest, [key]: value })

export const withHeld = latest => meds => ({
  ...reject(v => isNil(v) || !Number.isFinite(v), latest),
  ...meds,
})

// HA state string -> number or null ('unknown', 'unavailable', '' -> null).
export const parseState = s => {
  const n = Number.parseFloat(s)
  return Number.isFinite(n) ? n : null
}

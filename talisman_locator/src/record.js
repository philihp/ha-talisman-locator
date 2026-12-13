// Recorded spots: readings that the add-on takes from the Home Assistant
// history, for spots that give a time window instead of readings.
// A survey spot in spots.yaml can be just
//   - name: Living — couch
//     room: Living
//     truth: [10.6, 4.9, 0.6]
//     window: ['2026-12-14T10:00:00Z', '2026-12-14T10:01:00Z']
// and the add-on finds the readings of every configured device in that
// window. It keeps them in recorded.json next to spots.yaml, because the
// Home Assistant recorder deletes old history after some days.
// All functions are pure.
import { assocPath, chain, filter, isNil, map, path, reject } from 'ramda'
import { skips, spotKey, spotMedians } from './fit.js'
import { medians } from './window.js'
import { historySamples } from './replay.js'

const timeOf = s => Date.parse(s)

const windowOf = spot => {
  const [a, b] = spot.window ?? []
  const start = timeOf(a)
  const end = timeOf(b)
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? { start, end } : null
}

// Each (spot, device) pair that has a window that is over, no readings, no
// earlier attempt, and is one of the spot's devices (beacons, default all). recorded[key][device] === null marks "asked, nothing".
// -> [{ key, beacon, start, end }]
export const missingRecordings = (spots, beacons, recorded, now) => chain(spot => {
  const w = windowOf(spot)
  if (!w || w.end > now) return []
  return map(beacon => ({ key: spotKey(spot), beacon, ...w }), reject(
    beacon => skips(beacon)(spot)
      || spotMedians(recorded)(beacon)(spot) != null
      || path([spotKey(spot), beacon], recorded) === null,
    beacons,
  ))
}, spots)

// History result (history/history_during_period with include_start_time_state)
// -> { scanner key: median metres } over [start, end]. The state at the
// start counts from the start. An empty result gives null.
export const mediansOfHistory = (result, start, end) => {
  const samples = map(
    s => ({ ...s, t: Math.max(s.t, start) }),
    filter(s => s.t <= end, historySamples(result)),
  )
  const m = medians(samples)
  return Object.keys(m).length ? map(v => Math.round(v * 1000) / 1000, m) : null
}

export const addRecording = (recorded, key, beacon, meds) => assocPath([key, beacon], meds, recorded)

// Remove recordings of spots that are no longer in spots.yaml.
export const pruneRecordings = (recorded, spots) => {
  const keys = new Set(map(spotKey, spots))
  return Object.fromEntries(filter(([k]) => keys.has(k), Object.entries(recorded ?? {})))
}

export const hasWindow = spot => !isNil(windowOf(spot))

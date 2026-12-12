// Fingerprint match: compare the live medians with recorded spots, in log
// distance, with an unheard scanner counted as 30 m. Recorded spots in
// different places are always more than 2.0 apart, so a match closer than
// `threshold` means "the beacon is back at that recorded spot".
// This covers rooms the solver cannot reach (no scanners nearby).
import { head, map, sortBy, sum, prop, uniq, chain, keys } from 'ramda'

const UNHEARD = Math.log(30)

const vectorOf = scannerKeys => m => map(k => (m[k] == null ? UNHEARD : Math.log(m[k])), scannerKeys)

const distance = (a, b) => Math.sqrt(sum(a.map((x, i) => (x - b[i]) ** 2)))

// spots: [{ name, room, floor, medians }] -> medians -> best match or null
export const matchFingerprint = (spots, scannerKeys = uniq(chain(s => keys(s.medians), spots))) => medians => {
  if (spots.length === 0) return null
  const v = vectorOf(scannerKeys)
  const live = v(medians)
  return head(sortBy(prop('distance'), map(s => ({
    name: s.name, room: s.room, floor: s.floor, distance: distance(live, v(s.medians)),
  }), spots)))
}

// Pick the published room: the fingerprint wins only when it is a close match.
export const chooseRoom = (threshold = 1.2) => (solved, match) =>
  match && match.distance < threshold
    ? { room: match.room, floor: match.floor ?? solved?.floor, source: 'fingerprint' }
    : { room: solved?.room ?? null, floor: solved?.floor ?? null, source: 'solver' }

// The user's spots plus the shipped spots that the user's file lacks (by
// name), so new recorded spots reach an older copy in the config folder.
// The user's own spot wins when both have the same name.
export const mergeSpots = (defaults, user) => [
  ...user,
  ...defaults.filter(d => !user.some(u => u.name === d.name)),
]

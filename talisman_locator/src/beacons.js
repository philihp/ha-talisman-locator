// The devices to locate, from the add-on options. Each one is a Bermuda
// device whose distance sensors are sensor.<id>_distance_to_<scanner>.
// options.beacons: [{ beacon: id, name? }] or [id]. The older single
// option `beacon` still works and comes first. Pure.
import { addIndex, filter, isNil, join, map, pipe, reject, split, uniqBy, prop, toUpper } from 'ramda'

const mapIndexed = addIndex(map)

// Number of device colours on the maps (render.js): orange, blue, purple,
// green, pink. A sixth device takes the first colour again.
export const TONES = 5

// my_apple_watch -> My apple watch
export const titleOf = pipe(split('_'), filter(Boolean), join(' '), s => (s ? toUpper(s[0]) + s.slice(1) : s))

const entryOf = b => (typeof b === 'string' ? { id: b } : { id: b?.beacon, name: b?.name })

export const beaconsOf = options => pipe(
  o => [...(o.beacon ? [{ id: o.beacon }] : []), ...map(entryOf, o.beacons ?? [])],
  reject(b => isNil(b.id) || b.id === ''),
  uniqBy(prop('id')),
  list => (list.length ? list : [{ id: 'talisman' }]),
  mapIndexed((b, i) => ({ id: b.id, name: b.name || titleOf(b.id), tone: i % TONES })),
)(options ?? {})

// The distance sensor of one device for one scanner key.
export const entityOf = beacon => key => `sensor.${beacon}_distance_to_${key}`

// Which device an entity id belongs to, or null. Bermuda also has
// *_unfiltered_distance_to_* sensors: those are not ours.
export const beaconOfEntity = beacons => entityId => {
  const hit = beacons.find(b => entityId?.startsWith(`sensor.${b.id}_distance_to_`))
  return hit ? hit.id : null
}

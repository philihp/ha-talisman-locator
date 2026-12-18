// The devices to locate. Each one is a Bermuda device whose distance
// sensors are sensor.<id>_distance_to_<scanner>.
//
// The list comes from devices.yaml in the house folder, so a new device
// needs no new release and no add-on restart. If that file has no devices,
// the add-on options are used: options.beacons: [{ beacon: id, name? }] or
// [id]; the older single option `beacon` still works and comes first. Pure.
import { addIndex, filter, isNil, join, map, pipe, reject, split, uniqBy, prop, toUpper } from 'ramda'
import { colourOf } from './colours.js'

const mapIndexed = addIndex(map)

// my_apple_watch -> My apple watch
export const titleOf = pipe(split('_'), filter(Boolean), join(' '), s => (s ? toUpper(s[0]) + s.slice(1) : s))

const entryOf = b => (typeof b === 'string' ? { id: b } : { id: b?.beacon, name: b?.name, colour: b?.colour ?? b?.color })

// A list of entries to devices: { id, name, tone, colour }. tone is the
// place in the list; colour is the set of shades (colours.js).
const devicesOfEntries = pipe(
  reject(b => isNil(b.id) || b.id === ''),
  uniqBy(prop('id')),
  list => (list.length ? list : [{ id: 'talisman' }]),
  mapIndexed((b, i) => ({ id: b.id, name: b.name || titleOf(b.id), tone: i, colour: colourOf(b.colour, i) })),
)

export const beaconsOf = options => devicesOfEntries(
  [...(options?.beacon ? [{ id: options.beacon }] : []), ...map(entryOf, options?.beacons ?? [])],
)

// devices.yaml wins when it lists any device; else the add-on options.
export const devicesOf = (fileList, options) => (Array.isArray(fileList) && fileList.length
  ? devicesOfEntries(map(entryOf, fileList))
  : beaconsOf(options))

// The entries to write to devices.yaml for a device list.
export const entriesOf = map(b => ({ beacon: b.id, name: b.name }))

// Did the device list change in a way that needs new entities or states?
export const sameDevices = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// The distance sensor of one device for one scanner key.
export const entityOf = beacon => key => `sensor.${beacon}_distance_to_${key}`

// Which device an entity id belongs to, or null. Bermuda also has
// *_unfiltered_distance_to_* sensors: those are not ours.
export const beaconOfEntity = beacons => entityId => {
  const hit = beacons.find(b => entityId?.startsWith(`sensor.${b.id}_distance_to_`))
  return hit ? hit.id : null
}

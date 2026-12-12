// From per-scanner median distances to a position, floor and room.
// Steps: calibrate each distance, take the floor of the nearest scanner,
// solve in 3D inside that floor's height band, then snap to a room.
import { find, head, isNil, map, minBy, pipe, reduce, reject, toPairs } from 'ramda'
import { solve } from './solve.js'
import { applyCalibration } from './calibration.js'
import { claimedRoom, snapToRoom } from './geometry.js'

// Scanner entity ids end in _distance_to_<key>.
export const keyOfEntity = entityId => entityId.replace(/^sensor\..*?_distance_to_/, '')

export const anchorOf = floors => s => [s.x, s.y, floors[s.floor].floorZ + s.z]

// medians: { key: metres } -> [{ key, floor, anchor, distance, reported }]
export const buildReadings = ({ scanners, floors, calibration }) => {
  const cal = applyCalibration(calibration)
  const byKey = key => find(s => keyOfEntity(s.entity) === key, scanners)
  return pipe(
    toPairs,
    map(([key, reported]) => ({ key, reported, s: byKey(key) })),
    reject(({ s }) => isNil(s)),
    map(({ key, reported, s }) => ({
      key, reported, floor: s.floor, anchor: anchorOf(floors)(s), distance: cal(key, reported),
    })),
  )
}

export const nearest = readings => reduce(minBy(r => r.distance), head(readings), readings)

export const bandOf = (floors, floor, { min, max }) => ({
  min: [min[0], min[1], floors[floor].floorZ + 0.2],
  max: [max[0], max[1], floors[floor].floorZ + 2.2],
})

// config: { scanners, floors, rooms, calibration, footprint }
// Returns null when no scanner hears the beacon.
export const estimate = config => medians => {
  const readings = buildReadings(config)(medians)
  if (readings.length === 0) return null
  const near = nearest(readings)
  const floor = near.floor
  const solved = readings.length >= 3
    ? solve({ readings, bounds: bandOf(config.floors, floor, config.footprint) })
    : null
  const raw = solved ? solved.position : near.anchor
  const snap = snapToRoom(config.rooms, floor, [raw[0], raw[1]])
  const { point, snapped } = snap
  const room = claimedRoom(config.rooms, floor, point, snap.room)
  return {
    floor,
    room,
    position: [point[0], point[1], raw[2]],
    snapped,
    rms: solved ? solved.rms : null,
    scanners: readings.length,
    nearest: near.key,
  }
}

// Fill keys that an older copy of rooms.json in the config folder lacks
// (footprint, per-room labelAt) from the shipped defaults. The user's own
// values always win.
export const mergeHouse = (defaults, user) => ({
  ...defaults,
  ...user,
  rooms: map(r => {
    const d = find(x => x.name === r.name && x.floor === r.floor, defaults.rooms ?? [])
    return d ? { ...d, ...r } : r
  }, user.rooms ?? defaults.rooms),
})

// Fit the distance calibration and build the fingerprints from labelled
// spots. Pure: data in, data out. Used by the add-on at start and on every
// change of spots.yaml, and by tools/fit.js for the leave-one-out report.
// A spot: { name, room, truth: [x, y, z], medians: { key: metres }, calibrate? }
// A spot with calibrate: false is only a fingerprint: it is not in the fit.
import { chain, filter, fromPairs, includes, map, pipe, propSatisfies, reduce, reject, toPairs } from 'ramda'
import { fitDevice, fitPerScanner, identityCalibration } from './calibration.js'
import { estimate, keyOfEntity, anchorOf } from './locate.js'
import { median } from './window.js'

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

// The floor whose height band holds z: the highest floor with floorZ <= z.
export const floorOfZ = floors => z => Object.entries(floors)
  .filter(([, f]) => f.floorZ <= z)
  .sort(([, a], [, b]) => b.floorZ - a.floorZ)[0]?.[0] ?? null

const pairsOf = anchorByKey => spot => pipe(
  toPairs,
  filter(([k]) => anchorByKey[k]),
  map(([key, reported]) => ({ key, reported, actual: Math.max(dist(spot.truth, anchorByKey[key]), 0.3) })),
)(spot.medians)

const round4 = v => +v.toFixed(4)

// Solver bounds: the box from the origin to the far corner of all rooms.
export const boundsOf = rooms => {
  const pts = rooms.flatMap(r => r.poly)
  return { min: [0, 0], max: [Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))] }
}

// The readings of one device at one spot. A spot holds them in `devices`
// ({ device: medians }), or the add-on recorded them from the Home Assistant
// history of the spot's time window (`recorded`, keyed by spotKey). The
// older `medians` key holds the readings of `spot.beacon`, by default the
// Talisman, which recorded all the first spots.
export const LEGACY_BEACON = 'talisman'

export const spotKey = spot => `${spot.name}|${(spot.window ?? []).join('/')}`

// The devices that were at a spot: `with: [device, ...]`. A device that is
// not in the list has no readings at that spot, even if the add-on recorded
// some, because each device must have its own surveys. A spot without `with`
// keeps the readings it already has (the first spots), but the add-on
// records no new device for it (see record.js).
export const listsDevices = propSatisfies(Array.isArray, 'with')
export const wasAt = beacon => spot => !listsDevices(spot) || includes(beacon, spot.with)

const readingsOf = (recorded, beacon, spot) =>
  spot.devices?.[beacon]
  ?? recorded[spotKey(spot)]?.[beacon]
  ?? ((spot.beacon ?? LEGACY_BEACON) === beacon ? spot.medians : undefined)
  ?? null

export const spotMedians = (recorded = {}) => beacon => spot =>
  wasAt(beacon)(spot) ? readingsOf(recorded, beacon, spot) : null

const roundCal = cal => ({ a: round4(cal.a), b: round4(cal.b), offsets: map(round4, cal.offsets ?? {}) })

const fingerprintsOf = floors => map(s => ({
  name: s.name, room: s.room, floor: s.truth ? floorOfZ(floors)(s.truth[2]) : s.floor, at: s.truth, medians: s.medians,
}))

// house: { floors, rooms }, scanners, spots, beacons (device ids), recorded
// -> { reference, calibrations: { device: cal }, fingerprints: { device: [spot] } }
// The reference device is the one with the most labelled readings. Its
// calibration is fitted on its own. Every other device gets the reference
// calibration with its own level and per-scanner offsets (fitDevice), so a
// device with no recorded spots still works, and gets better with each spot.
export const fitDevices = ({ floors }, scanners, spots, beacons = [LEGACY_BEACON], recorded = {}) => {
  const anchorByKey = Object.fromEntries(map(s => [keyOfEntity(s.entity), anchorOf(floors)(s)], scanners))
  const spotsOf = beacon => pipe(
    map(s => ({ ...s, medians: spotMedians(recorded)(beacon)(s) })),
    reject(s => s.medians == null),
  )(spots)
  const pairsFor = beacon => chain(pairsOf(anchorByKey), filter(s => s.calibrate !== false && s.truth, spotsOf(beacon)))
  const counts = map(b => [b, pairsFor(b).length], beacons)
  const reference = reduce((best, [b, n]) => (n > best[1] ? [b, n] : best), [beacons[0], -1], counts)[0]
  const refPairs = pairsFor(reference)
  const refCal = refPairs.length > 1 ? fitPerScanner(refPairs) : identityCalibration
  return {
    reference,
    calibrations: fromPairs(map(b => [b, roundCal(b === reference ? refCal : fitDevice(refCal, pairsFor(b)))], beacons)),
    fingerprints: fromPairs(map(b => [b, fingerprintsOf(floors)(spotsOf(b))], beacons)),
  }
}

// One device (by default the Talisman): { calibration, fingerprints }.
export const fitHouse = (house, scanners, spots, beacon = LEGACY_BEACON, recorded = {}) => {
  const all = fitDevices(house, scanners, spots, [beacon], recorded)
  return { calibration: all.calibrations[beacon], fingerprints: all.fingerprints[beacon] }
}

// Leave-one-out report: for each calibrated spot, fit without it and solve it.
export const leaveOneOut = (house, scanners, spots) => {
  const { floors, rooms } = house
  const footprint = boundsOf(rooms)
  const anchorByKey = Object.fromEntries(map(s => [keyOfEntity(s.entity), anchorOf(floors)(s)], scanners))
  const fitSpots = filter(s => s.calibrate !== false && s.truth && s.medians, spots)
  const rows = map(spot => {
    const calibration = fitPerScanner(chain(pairsOf(anchorByKey), reject(s => s === spot, fitSpots)))
    const est = estimate({ scanners, floors, rooms, calibration, footprint })(spot.medians)
    return {
      name: spot.name,
      room: spot.room,
      est: est.room,
      floorOk: est.floor === floorOfZ(floors)(spot.truth[2]),
      err: dist(est.position, spot.truth),
    }
  }, filter(s => s.truth && s.medians, spots))
  return {
    rows,
    rooms: rows.filter(r => r.room === r.est).length,
    floors: rows.filter(r => r.floorOk).length,
    total: rows.length,
    medianError: rows.length ? median(map(r => r.err, rows)) : null,
  }
}

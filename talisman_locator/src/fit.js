// Fit the distance calibration and build the fingerprints from labelled
// spots. Pure: data in, data out. Used by the add-on at start and on every
// change of spots.yaml, and by tools/fit.js for the leave-one-out report.
// A spot: { name, room, truth: [x, y, z], medians: { key: metres }, calibrate? }
// A spot with calibrate: false is only a fingerprint: it is not in the fit.
import { chain, filter, map, pipe, reject, toPairs } from 'ramda'
import { fitPerScanner, identityCalibration } from './calibration.js'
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

// house: { floors, rooms, footprint }, scanners, spots -> { calibration, fingerprints }
export const fitHouse = ({ floors }, scanners, spots) => {
  const anchorByKey = Object.fromEntries(map(s => [keyOfEntity(s.entity), anchorOf(floors)(s)], scanners))
  const fitSpots = filter(s => s.calibrate !== false && s.truth, spots)
  const pairs = chain(pairsOf(anchorByKey), fitSpots)
  const full = pairs.length > 1 ? fitPerScanner(pairs) : identityCalibration
  return {
    calibration: { a: round4(full.a), b: round4(full.b), offsets: map(round4, full.offsets) },
    fingerprints: map(s => ({
      name: s.name, room: s.room, floor: s.truth ? floorOfZ(floors)(s.truth[2]) : s.floor, at: s.truth, medians: s.medians,
    }), spots),
  }
}

// Leave-one-out report: for each calibrated spot, fit without it and solve it.
export const leaveOneOut = (house, scanners, spots) => {
  const { floors, rooms } = house
  const footprint = boundsOf(rooms)
  const anchorByKey = Object.fromEntries(map(s => [keyOfEntity(s.entity), anchorOf(floors)(s)], scanners))
  const fitSpots = filter(s => s.calibrate !== false && s.truth, spots)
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
  }, filter(s => s.truth, spots))
  return {
    rows,
    rooms: rows.filter(r => r.room === r.est).length,
    floors: rows.filter(r => r.floorOk).length,
    total: rows.length,
    medianError: rows.length ? median(map(r => r.err, rows)) : null,
  }
}

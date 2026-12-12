// Fit defaults/calibration.json from calibration/spots.json and print a
// leave-one-out report. Run: npm run fit
import { readFileSync, writeFileSync } from 'node:fs'
import { chain, filter, map, pipe, reject, toPairs } from 'ramda'
import { fitPerScanner } from '../src/calibration.js'
import { estimate, keyOfEntity, anchorOf } from '../src/locate.js'
import { median } from '../src/window.js'

const here = p => new URL(`../${p}`, import.meta.url)
const load = p => JSON.parse(readFileSync(here(p), 'utf8'))
const { floors, rooms } = load('defaults/rooms.json')
const { scanners } = load('defaults/scanners.json')
const { spots } = load('calibration/spots.json')
// A spot with calibrate: false is only a fingerprint: it is not in the distance fit.
const fitSpots = filter(s => s.calibrate !== false, spots)
const footprint = { min: [0, 0], max: [14, 7.2] }

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const anchorByKey = Object.fromEntries(map(s => [keyOfEntity(s.entity), anchorOf(floors)(s)], scanners))

const pairsOf = spot => pipe(
  toPairs,
  filter(([k]) => anchorByKey[k]),
  map(([key, reported]) => ({ key, reported, actual: Math.max(dist(spot.truth, anchorByKey[key]), 0.3) })),
)(spot.medians)

const floorOfZ = z => (z < 3 ? '1F' : z < 6 ? '2F' : '3F')
const run = (spot, calibration) => estimate({ scanners, floors, rooms, calibration, footprint })(spot.medians)

const rows = map(spot => {
  const calibration = fitPerScanner(chain(pairsOf, reject(s => s === spot, fitSpots)))
  const est = run(spot, calibration)
  return {
    name: spot.name,
    room: spot.room,
    est: est.room,
    floorOk: est.floor === floorOfZ(spot.truth[2]),
    err: dist(est.position, spot.truth),
  }
}, spots)

rows.forEach(r => console.log(
  `${r.room === r.est ? 'ok  ' : 'MISS'} ${r.name.padEnd(58)} -> ${String(r.est).padEnd(10)} ${r.err.toFixed(2)} m`))
console.log(`leave-one-out: room ${rows.filter(r => r.room === r.est).length}/${rows.length}, `
  + `floor ${rows.filter(r => r.floorOk).length}/${rows.length}, median error ${median(map(r => r.err, rows)).toFixed(2)} m`)

const full = fitPerScanner(chain(pairsOf, fitSpots))
const rounded = {
  _note: `Fitted by tools/fit.js from ${fitSpots.length} labelled spots. true = a * reported^b * exp(offset[scanner]).`,
  a: +full.a.toFixed(4),
  b: +full.b.toFixed(4),
  offsets: map(v => +v.toFixed(4), full.offsets),
}
writeFileSync(here('defaults/calibration.json'), `${JSON.stringify(rounded, null, 1)}\n`)
writeFileSync(here('defaults/fingerprints.json'), `${JSON.stringify({
  _note: 'Recorded spots for fingerprint matching. Written by tools/fit.js from calibration/spots.json.',
  spots: map(s => ({ name: s.name, room: s.room, floor: floorOfZ(s.truth[2]), at: s.truth, medians: s.medians }), spots),
}, null, 1)}\n`)
console.log('wrote defaults/calibration.json', JSON.stringify({ a: rounded.a, b: rounded.b }))

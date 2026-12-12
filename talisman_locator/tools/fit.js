// Leave-one-out report for a house folder (default: the shipped seed).
// Run: npm run fit [-- <folder with rooms.yaml, scanners.yaml, spots.yaml>]
// With no folder it reads the shipped seed and rewrites the shipped
// defaults/calibration.json and defaults/fingerprints.json from it.
import { writeFileSync } from 'node:fs'
import { fitHouse, leaveOneOut } from '../src/fit.js'
import { readHouseDir, seedHouse } from '../src/house.js'

const dir = process.argv[2]
const { house, scanners, spots } = dir ? readHouseDir(dir) : seedHouse()
const report = leaveOneOut(house, scanners, spots)
report.rows.forEach(r => console.log(
  `${r.room === r.est ? 'ok  ' : 'MISS'} ${r.name.padEnd(58)} -> ${String(r.est).padEnd(10)} ${r.err.toFixed(2)} m`))
console.log(`leave-one-out: room ${report.rooms}/${report.total}, floor ${report.floors}/${report.total}, `
  + `median error ${report.medianError?.toFixed(2)} m`)

const { calibration, fingerprints } = fitHouse(house, scanners, spots)
if (!dir) {
  const here = p => new URL(`../${p}`, import.meta.url)
  writeFileSync(here('defaults/calibration.json'), `${JSON.stringify({
    _note: 'Fitted by tools/fit.js from calibration/spots.json. true = a * reported^b * exp(offset[scanner]).', ...calibration,
  }, null, 1)}\n`)
  writeFileSync(here('defaults/fingerprints.json'), `${JSON.stringify({
    _note: 'Recorded spots for fingerprint matching. Written by tools/fit.js from calibration/spots.json.', spots: fingerprints,
  }, null, 1)}\n`)
  console.log('wrote defaults/calibration.json', JSON.stringify({ a: calibration.a, b: calibration.b }))
} else {
  console.log('calibration', JSON.stringify(calibration))
}

// Leave-one-out report for a house folder (default: the example house).
// Run: npm run fit [-- <folder with rooms.yaml, scanners.yaml, spots.yaml>]
// Your own house folder is the talisman_locator folder in the Home Assistant
// config folder. Copy it here; it is not part of this repository.
import { fitHouse, leaveOneOut } from '../src/fit.js'
import { readHouseDir, seedHouse } from '../src/house.js'

const dir = process.argv[2]
const { house, scanners, spots } = dir ? readHouseDir(dir) : seedHouse()
const report = leaveOneOut(house, scanners, spots)
report.rows.forEach(r => console.log(
  `${r.room === r.est ? 'ok  ' : 'MISS'} ${r.name.padEnd(58)} -> ${String(r.est).padEnd(10)} ${r.err.toFixed(2)} m`))
console.log(`leave-one-out: room ${report.rooms}/${report.total}, floor ${report.floors}/${report.total}, `
  + `median error ${report.medianError?.toFixed(2)} m`)
console.log('calibration', JSON.stringify(fitHouse(house, scanners, spots).calibration))

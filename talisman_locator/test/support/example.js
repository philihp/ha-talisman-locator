// The fictional example house that the add-on ships as its seed, with the
// calibration fitted from its spots. The tests use it in place of a real house.
import { boundsOf, fitHouse } from '../../src/fit.js'
import { seedHouse } from '../../src/house.js'

export const { house, scanners, spots } = seedHouse()
export const { floors, rooms } = house
export const { calibration, fingerprints } = fitHouse(house, scanners, spots)
export const footprint = boundsOf(rooms)
export const config = { floors, rooms, scanners, calibration, footprint }
export const spot = name => spots.find(s => s.name.startsWith(name))

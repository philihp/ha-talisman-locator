// Write example/spots.json: labelled spots in the fictional example house,
// with Bermuda readings made from the geometry. The test suite uses them.
// A reading is the inverse of the calibration true = a * reported^b * exp(offset),
// with a small fixed noise per scanner and spot, so the output never changes.
// Scanners further than MAX_REPORTED away are not heard.
// Run: node tools/example.js
import { readFileSync, writeFileSync } from 'node:fs'
import { filter, fromPairs, pipe } from 'ramda'
import { anchorOf, keyOfEntity } from '../src/locate.js'
import { uniforms } from '../src/particle.js'

const here = p => new URL(`../example/${p}`, import.meta.url)
const load = p => JSON.parse(readFileSync(here(p), 'utf8'))
const { floors } = load('rooms.json')
const { scanners } = load('scanners.json')

export const TRUE_CAL = { a: 1, b: 0.6 }
const MAX_REPORTED = 40
const NOISE = 0.08

const SPOTS = [
  ['Garage — workbench', 'Garage', [1.5, 2, 1]],
  ['Kitchen — counter', 'Kitchen', [8, 1.5, 1]],
  ['Kitchen — table', 'Kitchen', [5.5, 2.5, 0.8]],
  ['Hall — front door', 'Hall', [1.5, 6.5, 1]],
  ['Living — couch', 'Living', [7.5, 6, 0.6]],
  ['Living — window', 'Living', [4.5, 7, 1]],
  ['Bedroom — bed', 'Bedroom', [2.5, 2, 3.6]],
  ['Office — desk', 'Office', [8.5, 2, 3.8]],
  ['Landing — stairs', 'Landing', [2, 6, 4]],
  ['Guest — bed', 'Guest', [7, 6, 3.6]],
  ['Studio — easel', 'Studio', [2, 2.5, 7]],
]

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const round2 = v => +v.toFixed(2)

const reported = (truth, noise) => s => {
  const actual = Math.max(dist(truth, anchorOf(floors)(s)), 0.3)
  return round2((actual / TRUE_CAL.a) ** (1 / TRUE_CAL.b) * Math.exp(NOISE * (2 * noise - 1)))
}

const spotOf = ([name, room, truth], i) => {
  const [noise] = uniforms(1000 + i)(scanners.length)
  const medians = pipe(
    s => s.map((sc, j) => [keyOfEntity(sc.entity), reported(truth, noise[j])(sc)]),
    filter(([, v]) => v <= MAX_REPORTED),
    fromPairs,
  )(scanners)
  return { name, room, truth, medians }
}

const spots = SPOTS.map(spotOf)

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(here('spots.json'), `${JSON.stringify({
    _note: 'Labelled spots in the example house. Written by tools/example.js from the geometry.',
    spots,
  }, null, 1)}\n`)
  console.log(`wrote example/spots.json: ${spots.length} spots`)
}

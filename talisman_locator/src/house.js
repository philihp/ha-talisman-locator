// The house files: rooms.yaml, scanners.yaml and spots.yaml in one folder
// (by default /homeassistant/talisman_locator, which is talisman_locator/
// in the Home Assistant config folder). They are the only source of truth
// for the house. The add-on fits the calibration and the fingerprints from
// spots.yaml itself, so a new spot needs no new release.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import YAML from 'yaml'
import { mergeHouse } from './locate.js'

const here = p => new URL(`../${p}`, import.meta.url).pathname
const readJson = f => JSON.parse(readFileSync(f, 'utf8'))
const readYaml = f => YAML.parse(readFileSync(f, 'utf8')) ?? {}

export const FILES = ['rooms.yaml', 'scanners.yaml', 'spots.yaml']

const EXAMPLE = '# This is a fictional EXAMPLE house. Replace it with your own house (see the add-on Documentation).\n'

const HEADERS = {
  'rooms.yaml': '# Talisman Locator: floors and room polygons, in metres.\n'
    + '# x is from the front wall to the rear, y from the right wall to the left.\n'
    + '# A room may claim a strip of a neighbour: claim: { Hall: 0.6 }\n',
  'scanners.yaml': '# Talisman Locator: scanner positions. z is the height above that floor.\n',
  'spots.yaml': '# Talisman Locator: labelled spots. The add-on fits the distance calibration\n'
    + '# and the fingerprints from this file when it starts and when the file changes.\n'
    + '# truth: [x, y, z] (z above the 1F floor). medians: Bermuda distance per scanner key.\n'
    + '# calibrate: false keeps a spot out of the distance fit (fingerprint only).\n'
    + '# A survey spot can give window: [start, end] instead of medians: the add-on\n'
    + '# takes every device\'s readings in that window from the history.\n',
}

// The shipped seed: the fictional example house in the example folder. The
// add-on writes it on the first start, so that it runs and shows the file
// format. The user replaces it with their own house.
export const seedHouse = () => {
  const { _note, ...house } = readJson(here('example/rooms.json'))
  return {
    house,
    scanners: readJson(here('example/scanners.json')).scanners,
    spots: readJson(here('example/spots.json')).spots,
  }
}

export const readHouseDir = dir => ({
  house: readYaml(join(dir, 'rooms.yaml')),
  scanners: readYaml(join(dir, 'scanners.yaml')).scanners ?? [],
  spots: readYaml(join(dir, 'spots.yaml')).spots ?? [],
})

// What to write for each missing file on the first start. Files from an
// older version in the add-on config folder (legacyDir) are carried over.
export const seedContent = legacyDir => {
  const seed = seedHouse()
  const legacy = name => (legacyDir && existsSync(join(legacyDir, name)) ? readJson(join(legacyDir, name)) : null)
  const oldRooms = legacy('rooms.json')
  const oldScanners = legacy('scanners.json')
  const oldSpots = legacy('fingerprints.json')?.spots ?? []
  const shippedNames = new Set(seed.spots.map(s => s.name))
  const { _note, ...rooms } = oldRooms ? mergeHouse(seed.house, oldRooms) : seed.house
  return {
    'rooms.yaml': rooms,
    'scanners.yaml': { scanners: oldScanners?.scanners ?? seed.scanners },
    'spots.yaml': {
      spots: [
        ...seed.spots,
        // Spots the user recorded in an older version have no true position:
        // they stay fingerprints only.
        ...oldSpots.filter(s => !shippedNames.has(s.name)).map(s => ({ ...s, calibrate: false })),
      ],
    },
  }
}

// Create the folder and any missing file. Returns the names it wrote.
export const ensureHouseDir = (dir, legacyDir) => {
  mkdirSync(dir, { recursive: true })
  const missing = FILES.filter(f => !existsSync(join(dir, f)))
  if (missing.length === 0) return []
  const content = seedContent(legacyDir)
  missing.forEach(f => writeFileSync(join(dir, f), HEADERS[f] + EXAMPLE + YAML.stringify(content[f], { lineWidth: 0 })))
  return missing
}

// Changes when any house file changes.
export const versionOf = dir => FILES
  .map(f => (existsSync(join(dir, f)) ? statSync(join(dir, f)).mtimeMs : 0))
  .join('|')

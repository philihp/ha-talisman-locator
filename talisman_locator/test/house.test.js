import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureDevicesFile, ensureHouseDir, readDevices, readHouseDir, seedHouse, versionOf } from '../src/house.js'
import { boundsOf, fitHouse, floorOfZ } from '../src/fit.js'

test('ensureHouseDir writes the seed once and keeps the user files', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'house-')), 'talisman_locator')
  assert.deepEqual(ensureHouseDir(dir, null), ['rooms.yaml', 'scanners.yaml', 'spots.yaml'])
  // The seed is the example house, and each file says so.
  assert.ok(readFileSync(join(dir, 'rooms.yaml'), 'utf8').includes('fictional EXAMPLE house'))
  writeFileSync(join(dir, 'scanners.yaml'), 'scanners: []\n')
  assert.deepEqual(ensureHouseDir(dir, null), [])
  assert.equal(readFileSync(join(dir, 'scanners.yaml'), 'utf8'), 'scanners: []\n')
})

test('devices.yaml is written once from the options, read back, and watched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'house-'))
  assert.equal(readDevices(dir), null)
  const before = versionOf(dir)
  assert.equal(ensureDevicesFile(dir, [{ beacon: 'talisman', name: 'Talisman' }]), true)
  assert.notEqual(versionOf(dir), before)
  assert.deepEqual(readDevices(dir), [{ beacon: 'talisman', name: 'Talisman' }])
  // The user's file is kept.
  writeFileSync(join(dir, 'devices.yaml'), 'devices:\n  - beacon: isutro\n    name: iSutro\n    colour: green\n')
  assert.equal(ensureDevicesFile(dir, [{ beacon: 'talisman' }]), false)
  assert.deepEqual(readDevices(dir), [{ beacon: 'isutro', name: 'iSutro', colour: 'green' }])
  // A file with no devices means: use the add-on options.
  writeFileSync(join(dir, 'devices.yaml'), 'devices: []\n')
  assert.equal(readDevices(dir), null)
})

test('the YAML house reads back the same as the seed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'house-'))
  ensureHouseDir(dir, null)
  const back = readHouseDir(dir)
  const seed = seedHouse()
  assert.deepEqual(back.scanners, seed.scanners)
  assert.deepEqual(back.spots, seed.spots)
  assert.deepEqual(back.house.rooms, seed.house.rooms)
})

test('an old add-on config folder carries over its rooms, scanners and own spots', () => {
  const legacy = mkdtempSync(join(tmpdir(), 'legacy-'))
  writeFileSync(join(legacy, 'scanners.json'), JSON.stringify({ scanners: [{ name: 'Only', entity: 'sensor.x_distance_to_only', floor: '1F', x: 1, y: 1, z: 1 }] }))
  writeFileSync(join(legacy, 'fingerprints.json'), JSON.stringify({ spots: [{ name: 'Mine', room: 'Living', floor: '1F', medians: { only: 2 } }] }))
  const dir = mkdtempSync(join(tmpdir(), 'house-'))
  ensureHouseDir(dir, legacy)
  const { scanners, spots } = readHouseDir(dir)
  assert.equal(scanners[0].name, 'Only')
  assert.deepEqual(spots.at(-1), { name: 'Mine', room: 'Living', floor: '1F', medians: { only: 2 }, calibrate: false })
})

test('versionOf changes when a house file changes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'house-'))
  ensureHouseDir(dir, null)
  const v = versionOf(dir)
  await new Promise(r => setTimeout(r, 20))
  writeFileSync(join(dir, 'spots.yaml'), 'spots: []\n')
  assert.notEqual(versionOf(dir), v)
})

test('fitHouse finds the calibration that made the example readings, and gives every spot a floor', () => {
  const { house, scanners, spots } = seedHouse()
  const { calibration, fingerprints } = fitHouse(house, scanners, spots)
  // tools/example.js made the readings with a = 1, b = 0.6 and 8% noise.
  assert.ok(Math.abs(calibration.a - 1) < 0.05, `a = ${calibration.a}`)
  assert.ok(Math.abs(calibration.b - 0.6) < 0.03, `b = ${calibration.b}`)
  assert.equal(fingerprints.length, spots.length)
  assert.ok(fingerprints.every(f => f.floor))
  assert.equal(floorOfZ(house.floors)(0.5), '1F')
  assert.equal(floorOfZ(house.floors)(4), '2F')
  assert.deepEqual(boundsOf(house.rooms), { min: [0, 0], max: [10, 8] })
})

test('fitDevices: the Talisman stays the reference, other devices start from it', async () => {
  const { fitDevices, fitHouse, spotKey } = await import('../src/fit.js')
  const { house, scanners, spots } = seedHouse()
  const none = fitDevices(house, scanners, spots, ['watch', 'talisman'])
  assert.equal(none.reference, 'talisman')
  assert.deepEqual(none.calibrations.watch, none.calibrations.talisman)
  assert.equal(none.fingerprints.watch.length, 0)
  assert.deepEqual(none.calibrations.talisman, fitHouse(house, scanners, spots).calibration)
  // The watch reads every distance 1.5x too far at three spots.
  const recorded = Object.fromEntries(spots.slice(0, 3).map(s => [spotKey(s), {
    watch: Object.fromEntries(Object.entries(s.medians).map(([k, v]) => [k, v * 1.5])),
  }]))
  const some = fitDevices(house, scanners, spots, ['talisman', 'watch'], recorded)
  assert.equal(some.fingerprints.watch.length, 3)
  assert.ok(some.calibrations.watch.a < some.calibrations.talisman.a)
  assert.equal(some.calibrations.talisman.a, none.calibrations.talisman.a)
})

test('fitDevices: a device not in a spot\'s `with` gets no readings there', async () => {
  const { fitDevices, spotKey } = await import('../src/fit.js')
  const { house, scanners, spots } = seedHouse()
  const listed = spots.map((s, i) => (i < 3 ? { ...s, with: ['talisman'] } : s))
  const recorded = Object.fromEntries(listed.slice(0, 3).map(s => [spotKey(s), {
    dog: Object.fromEntries(Object.entries(s.medians).map(([k, v]) => [k, v * 3])),
  }]))
  const fit = fitDevices(house, scanners, listed, ['talisman', 'dog'], recorded)
  assert.equal(fit.fingerprints.dog.length, 0)
  assert.deepEqual(fit.calibrations.dog, fit.calibrations.talisman)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureHouseDir, readHouseDir, seedHouse, versionOf } from '../src/house.js'
import { boundsOf, fitHouse, floorOfZ } from '../src/fit.js'

test('ensureHouseDir writes the seed once and keeps the user files', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'house-')), 'talisman_locator')
  assert.deepEqual(ensureHouseDir(dir, null), ['rooms.yaml', 'scanners.yaml', 'spots.yaml'])
  writeFileSync(join(dir, 'scanners.yaml'), 'scanners: []\n')
  assert.deepEqual(ensureHouseDir(dir, null), [])
  assert.equal(readFileSync(join(dir, 'scanners.yaml'), 'utf8'), 'scanners: []\n')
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
  writeFileSync(join(legacy, 'fingerprints.json'), JSON.stringify({ spots: [{ name: 'Mine', room: 'Den', floor: '1F', medians: { only: 2 } }] }))
  const dir = mkdtempSync(join(tmpdir(), 'house-'))
  ensureHouseDir(dir, legacy)
  const { scanners, spots } = readHouseDir(dir)
  assert.equal(scanners[0].name, 'Only')
  assert.deepEqual(spots.at(-1), { name: 'Mine', room: 'Den', floor: '1F', medians: { only: 2 }, calibrate: false })
})

test('versionOf changes when a house file changes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'house-'))
  ensureHouseDir(dir, null)
  const v = versionOf(dir)
  await new Promise(r => setTimeout(r, 20))
  writeFileSync(join(dir, 'spots.yaml'), 'spots: []\n')
  assert.notEqual(versionOf(dir), v)
})

test('fitHouse matches the shipped calibration and gives every spot a floor', () => {
  const { house, scanners, spots } = seedHouse()
  const { calibration, fingerprints } = fitHouse(house, scanners, spots)
  const shipped = JSON.parse(readFileSync(new URL('../defaults/calibration.json', import.meta.url), 'utf8'))
  assert.equal(calibration.a, shipped.a)
  assert.equal(calibration.b, shipped.b)
  assert.equal(fingerprints.length, spots.length)
  assert.ok(fingerprints.every(f => f.floor))
  assert.equal(floorOfZ(house.floors)(0.5), '1F')
  assert.equal(floorOfZ(house.floors)(4), '2F')
  assert.deepEqual(boundsOf(house.rooms), { min: [0, 0], max: [14, 7.2] })
})

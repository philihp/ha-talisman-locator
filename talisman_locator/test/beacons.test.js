import { test } from 'node:test'
import assert from 'node:assert/strict'
import { beaconOfEntity, beaconsOf, devicesOf, entityOf, entriesOf, sameDevices, titleOf } from '../src/beacons.js'

test('beaconsOf reads the list, keeps the old single option first, and drops repeats', () => {
  const b = beaconsOf({
    beacon: 'talisman',
    beacons: [{ beacon: 'talisman', name: 'Talisman' }, { beacon: 'my_apple_watch', name: 'Watch' }, 'deuterium_ble'],
  })
  assert.deepEqual(b.map(x => x.id), ['talisman', 'my_apple_watch', 'deuterium_ble'])
  assert.deepEqual(b.map(x => x.name), ['Talisman', 'Watch', 'Deuterium ble'])
  assert.deepEqual(b.map(x => x.tone), [0, 1, 2])
})

test('devices take the palette colours by place, and a sixth takes orange again', () => {
  const b = beaconsOf({ beacons: ['talisman', 'watch', 'phone', 'isutro', 'amulet', 'spare'] })
  assert.deepEqual(b.map(x => x.tone), [0, 1, 2, 3, 4, 5])
  assert.deepEqual(b.map(x => x.colour.pin), ['#D85A30', '#185FA5', '#7F3FBF', '#639922', '#D4537E', '#D85A30'])
})

test('devices.yaml wins over the add-on options, with names and colours', () => {
  const opts = { beacons: [{ beacon: 'talisman', name: 'Talisman' }] }
  const b = devicesOf([
    { beacon: 'talisman', name: 'Talisman' },
    { beacon: 'isutro', name: 'iSutro', colour: 'green' },
    { beacon: 'amulet', name: 'Amulet', color: '#123456' },
  ], opts)
  assert.deepEqual(b.map(x => x.id), ['talisman', 'isutro', 'amulet'])
  assert.deepEqual(b.map(x => x.name), ['Talisman', 'iSutro', 'Amulet'])
  assert.equal(b[1].colour.pin, '#639922')
  assert.equal(b[2].colour.pin, '#123456')
  // An empty or missing file falls back to the options.
  assert.deepEqual(devicesOf(null, opts).map(x => x.id), ['talisman'])
  assert.deepEqual(devicesOf([], opts).map(x => x.id), ['talisman'])
  assert.deepEqual(entriesOf(b), [
    { beacon: 'talisman', name: 'Talisman' }, { beacon: 'isutro', name: 'iSutro' }, { beacon: 'amulet', name: 'Amulet' },
  ])
  assert.ok(sameDevices(b, devicesOf([...['talisman', 'isutro', 'amulet']].map((x, i) => ({ beacon: x, name: b[i].name, colour: ['', 'green', '#123456'][i] })), opts)))
  assert.ok(!sameDevices(b, b.slice(1)))
})

test('beaconsOf falls back to the Talisman', () => {
  assert.deepEqual(beaconsOf({}).map(x => x.id), ['talisman'])
  assert.deepEqual(beaconsOf({ beacons: [] }).map(x => x.id), ['talisman'])
})

test('entities map to their device, and unfiltered sensors are not ours', () => {
  const of = beaconOfEntity(beaconsOf({ beacons: ['talisman', 'my_apple_watch'] }))
  assert.equal(of('sensor.talisman_distance_to_living_lamp'), 'talisman')
  assert.equal(of('sensor.my_apple_watch_distance_to_living_lamp'), 'my_apple_watch')
  assert.equal(of('sensor.my_apple_watch_unfiltered_distance_to_living_lamp'), null)
  assert.equal(of('light.living'), null)
  assert.equal(entityOf('deuterium_ble')('living_lamp'), 'sensor.deuterium_ble_distance_to_living_lamp')
  assert.equal(titleOf('my_apple_watch'), 'My apple watch')
})

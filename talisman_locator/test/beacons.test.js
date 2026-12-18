import { test } from 'node:test'
import assert from 'node:assert/strict'
import { beaconOfEntity, beaconsOf, entityOf, titleOf } from '../src/beacons.js'

test('beaconsOf reads the list, keeps the old single option first, and drops repeats', () => {
  const b = beaconsOf({
    beacon: 'talisman',
    beacons: [{ beacon: 'talisman', name: 'Talisman' }, { beacon: 'my_apple_watch', name: 'Watch' }, 'deuterium_ble'],
  })
  assert.deepEqual(b.map(x => x.id), ['talisman', 'my_apple_watch', 'deuterium_ble'])
  assert.deepEqual(b.map(x => x.name), ['Talisman', 'Watch', 'Deuterium ble'])
  assert.deepEqual(b.map(x => x.tone), [0, 1, 2])
})

test('five devices get five colours, and a sixth takes the first again', () => {
  const b = beaconsOf({ beacons: ['talisman', 'watch', 'phone', 'isutro', 'amulet', 'spare'] })
  assert.deepEqual(b.map(x => x.tone), [0, 1, 2, 3, 4, 0])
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

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { beaconOfEntity, beaconsOf, entityOf, titleOf } from '../src/beacons.js'

test('beaconsOf reads the list, keeps the old single option first, and drops repeats', () => {
  const b = beaconsOf({
    beacon: 'talisman',
    beacons: [{ beacon: 'talisman', name: 'Talisman' }, { beacon: 'philihp_s_apple_watch', name: 'Watch' }, 'deuterium_ble'],
  })
  assert.deepEqual(b.map(x => x.id), ['talisman', 'philihp_s_apple_watch', 'deuterium_ble'])
  assert.deepEqual(b.map(x => x.name), ['Talisman', 'Watch', 'Deuterium ble'])
  assert.deepEqual(b.map(x => x.tone), [0, 1, 2])
})

test('beaconsOf falls back to the Talisman', () => {
  assert.deepEqual(beaconsOf({}).map(x => x.id), ['talisman'])
  assert.deepEqual(beaconsOf({ beacons: [] }).map(x => x.id), ['talisman'])
})

test('entities map to their device, and unfiltered sensors are not ours', () => {
  const of = beaconOfEntity(beaconsOf({ beacons: ['talisman', 'philihp_s_apple_watch'] }))
  assert.equal(of('sensor.talisman_distance_to_den_switch'), 'talisman')
  assert.equal(of('sensor.philihp_s_apple_watch_distance_to_den_switch'), 'philihp_s_apple_watch')
  assert.equal(of('sensor.philihp_s_apple_watch_unfiltered_distance_to_den_switch'), null)
  assert.equal(of('light.den'), null)
  assert.equal(entityOf('deuterium_ble')('den_switch'), 'sensor.deuterium_ble_distance_to_den_switch')
  assert.equal(titleOf('philihp_s_apple_watch'), 'Philihp s apple watch')
})

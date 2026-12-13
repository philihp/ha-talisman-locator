import { test } from 'node:test'
import assert from 'node:assert/strict'
import { map } from 'ramda'
import { discoveryMessages, mapDiscovery, mapKey, stateMessage, topics } from '../src/discovery.js'

test('discovery gives one retained config per entity, all on one device', () => {
  const msgs = discoveryMessages('talisman', '0.1.0')
  assert.ok(msgs.length >= 5)
  const payloads = map(m => JSON.parse(m.payload), msgs)
  assert.ok(msgs.every(m => m.retain && m.topic.startsWith('homeassistant/sensor/talisman_locator_talisman_')))
  assert.equal(new Set(map(p => p.unique_id, payloads)).size, msgs.length)
  assert.ok(payloads.every(p => p.device.identifiers[0] === 'talisman_locator_talisman'))
  assert.ok(payloads.every(p => p.state_topic === topics('talisman').state))
})

test('state message rounds the position', () => {
  const m = stateMessage('talisman', {
    room: 'Den', floor: '1F', position: [9.5234, 4.8411, 2.2], rms: 0.81234, scanners: 9, nearest: 'den_switch', snapped: false,
  }, 0)
  const p = JSON.parse(m.payload)
  assert.deepEqual([p.room, p.floor, p.x, p.y, p.z, p.rms], ['Den', '1F', 9.52, 4.84, 2.2, 0.81])
})

test('no estimate publishes not_home', () => {
  assert.equal(JSON.parse(stateMessage('talisman', null, 0).payload).room, 'not_home')
})

test('map discovery is an SVG image entity on the same device', () => {
  const p = JSON.parse(mapDiscovery('talisman', '0.2.0').payload)
  assert.equal(p.content_type, 'image/svg+xml')
  assert.equal(p.image_topic, 'talisman_locator/talisman/map')
  assert.equal(p.device.identifiers[0], 'talisman_locator_talisman')
})

test('mapKey ignores small moves but sees a room change', () => {
  const a = { floor: '2F', room: 'Study', position: [7.50, 6.20, 3.9] }
  assert.equal(mapKey(a), mapKey({ ...a, position: [7.55, 6.18, 4.0] }))
  assert.notEqual(mapKey(a), mapKey({ ...a, room: 'Foyer' }))
  assert.equal(mapKey(null), 'none')
})

test('every entity needs both its device and the add-on to be online', async () => {
  const { ADDON_AVAILABILITY, allMapDiscovery } = await import('../src/discovery.js')
  const p = JSON.parse(discoveryMessages('philihp_s_apple_watch', '0.5.0', 'Watch')[0].payload)
  assert.equal(p.availability_mode, 'all')
  assert.deepEqual(p.availability.map(a => a.topic), [topics('philihp_s_apple_watch').availability, ADDON_AVAILABILITY])
  assert.equal(p.device.name, 'Watch locator')
  const all = JSON.parse(allMapDiscovery('0.5.0').payload)
  assert.equal(all.image_topic, 'talisman_locator/map')
  assert.equal(all.availability_topic, ADDON_AVAILABILITY)
})

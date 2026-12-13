// MQTT discovery messages and the state message. Pure: returns
// [{ topic, payload, retain }] for the shell to publish.
import { map } from 'ramda'

export const topics = beacon => {
  const base = `talisman_locator/${beacon}`
  return { base, state: `${base}/state`, availability: `${base}/availability`, map: `${base}/map` }
}

const round = (v, places = 2) => (v == null ? null : Math.round(v * 10 ** places) / 10 ** places)

const entities = [
  { field: 'room', name: 'Room', icon: 'mdi:map-marker', attributes: true },
  { field: 'floor', name: 'Floor', icon: 'mdi:stairs' },
  { field: 'x', name: 'X', unit: 'm', icon: 'mdi:axis-x-arrow', measurement: true },
  { field: 'y', name: 'Y', unit: 'm', icon: 'mdi:axis-y-arrow', measurement: true },
  { field: 'z', name: 'Z', unit: 'm', icon: 'mdi:axis-z-arrow', measurement: true },
  { field: 'rms', name: 'Fit error', unit: 'm', icon: 'mdi:target', measurement: true, diagnostic: true },
  { field: 'spread', name: 'Spread', unit: 'm', icon: 'mdi:blur', measurement: true, diagnostic: true },
  { field: 'scanners', name: 'Scanners heard', icon: 'mdi:access-point', measurement: true, diagnostic: true },
]

const deviceOf = (beacon, version) => ({
  identifiers: [`talisman_locator_${beacon}`],
  name: `${beacon[0].toUpperCase()}${beacon.slice(1)} locator`,
  manufacturer: 'talisman_locator add-on',
  model: 'BLE trilateration and particle filter',
  sw_version: version,
})

export const discoveryMessages = (beacon, version) => {
  const t = topics(beacon)
  const device = deviceOf(beacon, version)
  return map(e => ({
    topic: `homeassistant/sensor/talisman_locator_${beacon}_${e.field}/config`,
    retain: true,
    payload: JSON.stringify({
      name: e.name,
      unique_id: `talisman_locator_${beacon}_${e.field}`,
      object_id: `${beacon}_locator_${e.field}`,
      state_topic: t.state,
      value_template: `{{ value_json.${e.field} }}`,
      availability_topic: t.availability,
      icon: e.icon,
      device,
      ...(e.unit ? { unit_of_measurement: e.unit } : {}),
      ...(e.measurement ? { state_class: 'measurement' } : {}),
      ...(e.diagnostic ? { entity_category: 'diagnostic' } : {}),
      ...(e.attributes ? { json_attributes_topic: t.state } : {}),
    }),
  }), entities)
}

// estimate (from locate.estimate) or null, plus the room choice from
// fingerprint.chooseRoom and the fingerprint match -> state message
export const stateMessage = (beacon, est, now, choice = null, match = null) => ({
  topic: topics(beacon).state,
  retain: true,
  payload: JSON.stringify(est
    ? {
      room: (choice ? choice.room : est.room) ?? 'unknown',
      floor: choice ? choice.floor : est.floor,
      room_source: choice ? choice.source : 'solver',
      solver_room: est.room,
      fingerprint: match ? match.name : null,
      fingerprint_distance: match ? round(match.distance) : null,
      x: round(est.position[0]),
      y: round(est.position[1]),
      z: round(est.position[2]),
      position_source: est.positionSource ?? 'solver',
      rms: round(est.rms),
      spread: round(est.spread),
      floor_share: round(est.floorShare),
      scanners: est.scanners,
      nearest: est.nearest,
      snapped: est.snapped,
      updated: new Date(now).toISOString(),
    }
    : { room: 'not_home', floor: null, x: null, y: null, z: null, rms: null, spread: null, scanners: 0, updated: new Date(now).toISOString() }),
})

// MQTT image entity that shows the rendered house map (SVG).
export const mapDiscovery = (beacon, version) => ({
  topic: `homeassistant/image/talisman_locator_${beacon}_map/config`,
  retain: true,
  payload: JSON.stringify({
    name: 'Map',
    unique_id: `talisman_locator_${beacon}_map`,
    object_id: `${beacon}_locator_map`,
    image_topic: topics(beacon).map,
    content_type: 'image/svg+xml',
    availability_topic: topics(beacon).availability,
    device: deviceOf(beacon, version),
  }),
})

// A key that changes only when the map would look different.
export const mapKey = est => (est
  ? `${est.floor}|${est.room}|${Math.round(est.position[0] * 4)}|${Math.round(est.position[1] * 4)}`
  : 'none')

// MQTT discovery messages and the state message. Pure: returns
// [{ topic, payload, retain }] for the shell to publish.
import { map } from 'ramda'

// The add-on's own availability: its MQTT last will. Every entity needs
// both this and its device's availability topic to be online.
export const ADDON_AVAILABILITY = 'talisman_locator/availability'
export const ALL_MAP = 'talisman_locator/map'

const availabilityOf = beacon => ({
  availability: [{ topic: topics(beacon).availability }, { topic: ADDON_AVAILABILITY }],
  availability_mode: 'all',
})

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

const deviceOf = (beacon, version, name = `${beacon[0].toUpperCase()}${beacon.slice(1)}`) => ({
  identifiers: [`talisman_locator_${beacon}`],
  name: `${name} locator`,
  manufacturer: 'talisman_locator add-on',
  model: 'BLE trilateration and particle filter',
  sw_version: version,
})

export const discoveryMessages = (beacon, version, name) => {
  const t = topics(beacon)
  const device = deviceOf(beacon, version, name)
  return map(e => ({
    topic: `homeassistant/sensor/talisman_locator_${beacon}_${e.field}/config`,
    retain: true,
    payload: JSON.stringify({
      name: e.name,
      unique_id: `talisman_locator_${beacon}_${e.field}`,
      object_id: `${beacon}_locator_${e.field}`,
      state_topic: t.state,
      value_template: `{{ value_json.${e.field} }}`,
      ...availabilityOf(beacon),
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
export const mapDiscovery = (beacon, version, name) => ({
  topic: `homeassistant/image/talisman_locator_${beacon}_map/config`,
  retain: true,
  payload: JSON.stringify({
    name: 'Map',
    unique_id: `talisman_locator_${beacon}_map`,
    object_id: `${beacon}_locator_map`,
    image_topic: topics(beacon).map,
    content_type: 'image/svg+xml',
    ...availabilityOf(beacon),
    device: deviceOf(beacon, version, name),
  }),
})

// One map with every device, on the add-on's own device.
export const allMapDiscovery = version => ({
  topic: 'homeassistant/image/talisman_locator_all_map/config',
  retain: true,
  payload: JSON.stringify({
    name: 'Map of all devices',
    unique_id: 'talisman_locator_all_map',
    object_id: 'talisman_locator_all_map',
    image_topic: ALL_MAP,
    content_type: 'image/svg+xml',
    availability_topic: ADDON_AVAILABILITY,
    device: {
      identifiers: ['talisman_locator'],
      name: 'Talisman locator',
      manufacturer: 'talisman_locator add-on',
      model: 'BLE trilateration and particle filter',
      sw_version: version,
    },
  }),
})

// Whether the map must be drawn again. drawn: what the last map showed,
// as { est } (est is null when the device was not heard), or null when no
// map is drawn yet. A new room or floor, or a move of minMove metres or more
// from the drawn position, needs a new map. Smaller moves do not: each new
// image makes the dashboard load it again, which flickers.
export const mapMoved = minMove => (drawn, est) => {
  if (!drawn) return true
  const was = drawn.est
  if (!was || !est) return was !== est
  if (was.floor !== est.floor || was.room !== est.room) return true
  return Math.hypot(was.position[0] - est.position[0], was.position[1] - est.position[1]) >= minMove
}

// Empty retained configs: Home Assistant removes the entities of a device
// that left the device list.
export const removalMessages = beacon => map(
  m => ({ topic: m.topic, payload: '', retain: true }),
  [...discoveryMessages(beacon, '', beacon), mapDiscovery(beacon, '', beacon)],
)

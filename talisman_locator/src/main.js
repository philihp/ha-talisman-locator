// Add-on entry point: the only impure module.
// In:  Home Assistant websocket (state_changed for sensor.<beacon>_distance_to_*).
// Out: MQTT discovery + one JSON state message every interval.
import { readFileSync, existsSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import mqtt from 'mqtt'
import { filter, forEach } from 'ramda'
import { addSample, prune, medians, parseState, updateLatest, withHeld } from './window.js'
import { estimate, keyOfEntity, mergeHouse } from './locate.js'
import { blendPosition, mergeSpots } from './fingerprint.js'
import { renderMap } from './render.js'
import { discoveryMessages, stateMessage, topics, mapDiscovery, mapKey } from './discovery.js'
import { identityCalibration } from './calibration.js'
import { matchFingerprint, chooseRoom } from './fingerprint.js'

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version
const S6_ENV = '/run/s6/container_environment/SUPERVISOR_TOKEN'
const TOKEN = process.env.SUPERVISOR_TOKEN
  ?? (existsSync(S6_ENV) ? readFileSync(S6_ENV, 'utf8').trim() : undefined)
const CONFIG_DIR = process.env.CONFIG_DIR ?? '/config'
const SUPERVISOR = process.env.SUPERVISOR_HOST ?? 'supervisor'
const OPTIONS_FILE = process.env.OPTIONS_FILE ?? '/data/options.json'
const DEFAULTS_DIR = new URL('../defaults/', import.meta.url).pathname

const log = (...a) => console.log(new Date().toISOString(), ...a)
const readJson = f => JSON.parse(readFileSync(f, 'utf8'))

const options = existsSync(OPTIONS_FILE) ? readJson(OPTIONS_FILE) : {}
const beacon = options.beacon ?? 'talisman'
const windowSeconds = options.window_seconds ?? 60
const intervalSeconds = options.interval_seconds ?? 10

// Copy the default house files on first start so the user can edit them.
const ensureFile = name => {
  const target = join(CONFIG_DIR, name)
  if (!existsSync(target) && existsSync(join(DEFAULTS_DIR, name))) {
    copyFileSync(join(DEFAULTS_DIR, name), target)
    log(`wrote default ${target}`)
  }
  return target
}

const loadConfig = () => {
  const house = mergeHouse(readJson(join(DEFAULTS_DIR, 'rooms.json')), readJson(ensureFile('rooms.json')))
  const { floors, rooms } = house
  const { scanners } = readJson(ensureFile('scanners.json'))
  const calFile = ensureFile('calibration.json')
  const calibration = existsSync(calFile) ? readJson(calFile) : identityCalibration
  const fpFile = ensureFile('fingerprints.json')
  const fingerprints = mergeSpots(
    readJson(join(DEFAULTS_DIR, 'fingerprints.json')).spots,
    existsSync(fpFile) ? readJson(fpFile).spots : [],
  )
  return { house, floors, rooms, scanners, calibration, fingerprints, footprint: { min: [0, 0], max: [14, 7.2] } }
}

const config = loadConfig()
log(`talisman_locator ${VERSION}: beacon=${beacon}, ${config.scanners.length} scanners, window ${windowSeconds}s, supervisor token ${TOKEN ? 'present' : 'MISSING'}`)

const prefix = `sensor.${beacon}_distance_to_`
const match = matchFingerprint(config.fingerprints, config.scanners.map(s => keyOfEntity(s.entity)))
const choose = chooseRoom(options.fingerprint_threshold ?? 1.2)
const blend = blendPosition(options.fingerprint_threshold ?? 1.2)
const isOurs = id => id?.startsWith(prefix)

// --- state held by the shell ---
let window = []
let latest = {}
let lastMap = null
let lastMapAt = 0
const push = (entityId, state, t) => {
  const sample = { key: keyOfEntity(entityId), value: parseState(state), t }
  window = addSample(sample)(window)
  latest = updateLatest(sample)(latest)
}

// --- MQTT ---
const supervisorGet = async path => {
  const res = await fetch(`http://${SUPERVISOR}${path}`, { headers: { Authorization: `Bearer ${TOKEN}` } })
  if (!res.ok) throw new Error(`supervisor ${path}: ${res.status} ${await res.text()}`)
  return (await res.json()).data
}

const mqttCreds = await supervisorGet('/services/mqtt')
const t = topics(beacon)
const client = mqtt.connect({
  host: mqttCreds.host,
  port: mqttCreds.port,
  protocol: mqttCreds.ssl ? 'mqtts' : 'mqtt',
  username: mqttCreds.username,
  password: mqttCreds.password,
  will: { topic: t.availability, payload: 'offline', retain: true },
})
const publish = ({ topic, payload, retain }) => client.publish(topic, payload, { retain })

client.on('connect', () => {
  log('mqtt connected')
  forEach(publish, [...discoveryMessages(beacon, VERSION), mapDiscovery(beacon, VERSION)])
  lastMap = null
  publish({ topic: t.availability, payload: 'online', retain: true })
})
client.on('error', e => log('mqtt error', e.message))

// --- Home Assistant websocket ---
// Reconnect after any close or error, with backoff up to 60 s. A watchdog
// forces a reconnect when no event has come for 2 minutes (HA sends many
// state_changed events a minute, so silence means a dead connection).
let ha = null
let lastHaMessageAt = 0
let haUp = false

const connectHa = (attempt = 0) => {
  const ws = new WebSocket(`ws://${SUPERVISOR}/core/websocket`)
  ha = ws
  let id = 1
  let retried = false
  const retry = why => {
    if (retried) return
    retried = true
    haUp = false
    try { ws.close() } catch { /* already closed */ }
    const wait = Math.min(60, 2 ** attempt)
    log(`ha websocket ${why}, retry in ${wait}s`)
    setTimeout(() => connectHa(attempt + 1), wait * 1000)
  }
  const send = msg => ws.send(JSON.stringify({ id: id++, ...msg }))
  ws.addEventListener('message', ({ data }) => {
    lastHaMessageAt = Date.now()
    const msg = JSON.parse(data)
    if (msg.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: TOKEN }))
    else if (msg.type === 'auth_invalid') retry('auth invalid')
    else if (msg.type === 'auth_ok') {
      log('ha connected')
      attempt = 0
      haUp = true
      // Readings from before a disconnect are stale: start the window again
      // from the states that get_states returns.
      window = []
      latest = {}
      send({ type: 'get_states' })
      send({ type: 'subscribe_events', event_type: 'state_changed' })
    } else if (msg.type === 'result' && Array.isArray(msg.result)) {
      const now = Date.now()
      forEach(s => push(s.entity_id, s.state, now), filter(s => isOurs(s.entity_id), msg.result))
    } else if (msg.type === 'event') {
      const { entity_id: eid, new_state: ns } = msg.event.data
      if (isOurs(eid) && ns) push(eid, ns.state, Date.parse(ns.last_updated) || Date.now())
    }
  })
  ws.addEventListener('close', () => retry('closed'))
  ws.addEventListener('error', e => retry(`error: ${e.message ?? e.type ?? e}`))
}
connectHa()

setInterval(() => {
  if (haUp && Date.now() - lastHaMessageAt > 120_000) {
    log('ha websocket silent for 2 minutes, reconnecting')
    ha?.dispatchEvent(new Event('close'))
  }
}, 30_000)

// --- tick ---
setInterval(() => {
  const now = Date.now()
  window = prune(now, windowSeconds)(window)
  const meds = withHeld(latest, now, windowSeconds * 10)(medians(window))
  const solved = estimate(config)(meds)
  const fp = solved ? match(meds) : null
  const choice = solved ? choose(solved, fp) : null
  const est = solved ? blend(solved, fp, choice.floor) : null
  if (!client.connected) return
  // While HA data is missing, show the entities as unavailable, not a stale room.
  publish({ topic: t.availability, payload: haUp ? 'online' : 'offline', retain: true })
  if (!haUp) return
  publish(stateMessage(beacon, est, now, choice, fp))
  // Redraw the map only when the room, floor or rounded position changes,
  // and at least every 5 minutes so the caption time stays fresh.
  const shown = est ? { ...est, room: choice.room, floor: choice.floor } : null
  const key = mapKey(shown)
  if (key !== lastMap || now - lastMapAt > 300_000) {
    const hhmm = new Date(now).toISOString().slice(11, 16)
    const svg = renderMap(config.house, config.scanners, shown && { ...shown, updated: `${hhmm} UTC` })
    publish({ topic: t.map, payload: svg, retain: true })
    lastMap = key
    lastMapAt = now
  }
}, intervalSeconds * 1000)

const stop = () => {
  publish({ topic: t.availability, payload: 'offline', retain: true })
  client.end(false, {}, () => process.exit(0))
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)

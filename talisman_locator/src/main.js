// Add-on entry point: the only impure module.
// In:  Home Assistant websocket (state_changed for sensor.<beacon>_distance_to_*).
// Out: MQTT discovery + one JSON state message every interval.
import { readFileSync, existsSync } from 'node:fs'
import mqtt from 'mqtt'
import { filter, forEach } from 'ramda'
import { addSample, prune, medians, parseState, updateLatest, withHeld } from './window.js'
import { buildReadings, estimate, keyOfEntity } from './locate.js'
import { init as initCloud, step as stepCloud, summary as cloudSummary, withParticles, sampleOf } from './particle.js'
import { blendPosition, matchFingerprint, chooseRoom } from './fingerprint.js'
import { renderMap } from './render.js'
import { historySamples, joinLatest, joinWindows, replay } from './replay.js'
import { discoveryMessages, stateMessage, topics, mapDiscovery, mapKey } from './discovery.js'
import { boundsOf, fitHouse } from './fit.js'
import { ensureHouseDir, readHouseDir, versionOf } from './house.js'

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version
const S6_ENV = '/run/s6/container_environment/SUPERVISOR_TOKEN'
const TOKEN = process.env.SUPERVISOR_TOKEN
  ?? (existsSync(S6_ENV) ? readFileSync(S6_ENV, 'utf8').trim() : undefined)
const CONFIG_DIR = process.env.CONFIG_DIR ?? '/config'
const SUPERVISOR = process.env.SUPERVISOR_HOST ?? 'supervisor'
const OPTIONS_FILE = process.env.OPTIONS_FILE ?? '/data/options.json'

const log = (...a) => console.log(new Date().toISOString(), ...a)
const readJson = f => JSON.parse(readFileSync(f, 'utf8'))

const options = existsSync(OPTIONS_FILE) ? readJson(OPTIONS_FILE) : {}
const beacon = options.beacon ?? 'talisman'
const windowSeconds = options.window_seconds ?? 60
const intervalSeconds = options.interval_seconds ?? 10
const useParticles = (options.position_filter ?? 'particle') === 'particle'
// The medians come from a window that is longer than the interval, so the
// same readings come back on many ticks. The evidence exponent counts each
// reading about once over the window.
const backfillMinutes = options.backfill_minutes ?? 30
const particleOpts = {
  count: options.particles ?? 500,
  walkSpeed: options.walk_speed ?? 1.4,
  evidence: Math.min(1, intervalSeconds / windowSeconds),
}

// The house files live in HOUSE_DIR (talisman_locator/ in the Home
// Assistant config folder). On the first start, the add-on writes them from
// the shipped seed and from the files of an older version in CONFIG_DIR.
const HOUSE_DIR = options.house_dir ?? process.env.HOUSE_DIR ?? '/homeassistant/talisman_locator'

const loadConfig = () => {
  const { house, scanners, spots } = readHouseDir(HOUSE_DIR)
  const { calibration, fingerprints } = fitHouse(house, scanners, spots)
  return {
    house, floors: house.floors, rooms: house.rooms, scanners, calibration, fingerprints,
    footprint: boundsOf(house.rooms),
  }
}

const written = ensureHouseDir(HOUSE_DIR, CONFIG_DIR)
if (written.length) log(`wrote ${written.join(', ')} to ${HOUSE_DIR}`)
let config = loadConfig()
let houseVersion = versionOf(HOUSE_DIR)
log(`talisman_locator ${VERSION}: beacon=${beacon}, house ${HOUSE_DIR}, ${config.scanners.length} scanners, ${config.fingerprints.length} spots, window ${windowSeconds}s, `
  + `filter ${useParticles ? `particle (${particleOpts.count}, ${particleOpts.walkSpeed} m/s)` : 'none'}, supervisor token ${TOKEN ? 'present' : 'MISSING'}`)

const prefix = `sensor.${beacon}_distance_to_`
const matcherOf = c => matchFingerprint(c.fingerprints, c.scanners.map(s => keyOfEntity(s.entity)))
let match = matcherOf(config)
let cloud = initCloud(config, particleOpts)
let lastTickAt = Date.now()

// Reload the house files when one changes. A file that does not parse
// keeps the last good configuration, so a typo never stops the add-on.
const reloadIfChanged = () => {
  const v = versionOf(HOUSE_DIR)
  if (v === houseVersion) return
  houseVersion = v
  try {
    config = loadConfig()
    match = matcherOf(config)
    cloud = initCloud(config, particleOpts)
    lastMap = null
    log(`reloaded ${HOUSE_DIR}: ${config.scanners.length} scanners, ${config.fingerprints.length} spots, `
      + `calibration a=${config.calibration.a} b=${config.calibration.b}`)
  } catch (e) {
    log(`could not reload ${HOUSE_DIR}, keeping the last good files: ${e.message}`)
  }
}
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
  const send = msg => {
    const n = id++
    ws.send(JSON.stringify({ id: n, ...msg }))
    return n
  }
  let historyId = null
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
      // Backfill: ask for the last backfill_minutes of distances and run
      // the particle filter over them, so it starts warm.
      historyId = useParticles && backfillMinutes > 0
        ? send({
          type: 'history/history_during_period',
          start_time: new Date(Date.now() - backfillMinutes * 60_000).toISOString(),
          entity_ids: config.scanners.map(s => s.entity),
          minimal_response: true,
          no_attributes: true,
          include_start_time_state: true,
          significant_changes_only: false,
        })
        : null
      send({ type: 'get_states' })
      send({ type: 'subscribe_events', event_type: 'state_changed' })
    } else if (msg.type === 'result' && msg.id === historyId) {
      historyId = null
      if (!msg.success) {
        log(`backfill failed: ${msg.error?.message ?? 'no history'}`)
        return
      }
      const now = Date.now()
      const samples = historySamples(msg.result)
      const back = replay({ config, opts: particleOpts, windowSeconds, intervalSeconds })(
        samples, now - backfillMinutes * 60_000, now, initCloud(config, particleOpts),
      )
      cloud = back.cloud
      window = joinWindows(back.window, window)
      latest = joinLatest(back.latest, latest)
      lastTickAt = now
      const last = back.path.at(-1)
      log(`backfill: ${samples.length} readings over ${backfillMinutes} min, ${back.path.length} ticks`
        + (last ? `, now ${last.floor} (${last.x.toFixed(1)}, ${last.y.toFixed(1)}) spread ${last.spread.toFixed(2)} m` : ''))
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
  reloadIfChanged()
  window = prune(now, windowSeconds)(window)
  const meds = withHeld(latest, now, windowSeconds * 10)(medians(window))
  const dt = (now - lastTickAt) / 1000
  lastTickAt = now
  if (useParticles) cloud = stepCloud(config, particleOpts)(dt, buildReadings(config)(meds))(cloud)
  const solved = useParticles
    ? withParticles(config.rooms)(estimate(config)(meds), cloudSummary(config.floors, particleOpts)(cloud))
    : estimate(config)(meds)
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
  const shown = est
    ? { ...est, room: choice.room, floor: choice.floor, cloud: useParticles ? sampleOf(80)(cloud) : [] }
    : null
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

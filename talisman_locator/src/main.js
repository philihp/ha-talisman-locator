// Add-on entry point: the only impure module.
// In:  Home Assistant websocket (state_changed for sensor.<device>_distance_to_*,
//      and the history for backfills and survey spots).
// Out: MQTT discovery + one JSON state message per device every interval.
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import mqtt from 'mqtt'
import { chain, filter, forEach, map } from 'ramda'
import { addSample, prune, medians, parseState, updateLatest, withHeld } from './window.js'
import { buildReadings, estimate, keyOfEntity } from './locate.js'
import { init as initCloud, step as stepCloud, summary as cloudSummary, withParticles, sampleOf } from './particle.js'
import { blendPosition, matchFingerprint, chooseRoom } from './fingerprint.js'
import { renderMap, renderMapAll } from './render.js'
import { historySamples, joinLatest, joinWindows, replay } from './replay.js'
import {
  ADDON_AVAILABILITY, ALL_MAP, allMapDiscovery, discoveryMessages, removalMessages, stateMessage, topics, mapDiscovery, mapMoved,
} from './discovery.js'
import { boundsOf, fitDevices } from './fit.js'
import { beaconOfEntity, beaconsOf, devicesOf, entityOf, entriesOf, sameDevices } from './beacons.js'
import { addRecording, mediansOfHistory, missingRecordings } from './record.js'
import { DEVICES_FILE, ensureDevicesFile, ensureHouseDir, readDevices, readHouseDir, versionOf } from './house.js'
import { CARD_FILE, CARD_URL, installCard } from './card.js'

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
const windowSeconds = options.window_seconds ?? 60
const intervalSeconds = options.interval_seconds ?? 10
const useParticles = (options.position_filter ?? 'particle') === 'particle'
const backfillMinutes = options.backfill_minutes ?? 30
const mapTheme = options.map_theme ?? 'auto'
const moved = mapMoved(options.map_min_move ?? 0)
// The medians come from a window that is longer than the interval, so the
// same readings come back on many ticks. The evidence exponent counts each
// reading about once over the window.
const particleOpts = {
  count: options.particles ?? 500,
  walkSpeed: options.walk_speed ?? 1.4,
  evidence: Math.min(1, intervalSeconds / windowSeconds),
}

// The house files live in HOUSE_DIR (talisman_locator/ in the Home
// Assistant config folder). On the first start, the add-on writes them from
// the shipped seed and from the files of an older version in CONFIG_DIR.
const HOUSE_DIR = options.house_dir ?? process.env.HOUSE_DIR ?? '/homeassistant/talisman_locator'
const RECORDED_FILE = join(HOUSE_DIR, 'recorded.json')

// The devices: from devices.yaml in the house folder (written from the
// add-on options on the first start), read again when the file changes.
if (ensureDevicesFile(HOUSE_DIR, entriesOf(beaconsOf(options)))) log(`wrote ${DEVICES_FILE} to ${HOUSE_DIR} from the add-on options`)
const readDeviceList = () => devicesOf(readDevices(HOUSE_DIR), options)
let beacons = readDeviceList()
let ids = beacons.map(b => b.id)
let deviceOfEntity = beaconOfEntity(beacons)
const colours = () => beacons.map(b => b.colour)

// Readings that the add-on took from the history for spots with a window.
let recorded = {}
try { recorded = existsSync(RECORDED_FILE) ? readJson(RECORDED_FILE) : {} } catch (e) { log(`ignoring ${RECORDED_FILE}: ${e.message}`) }
const saveRecorded = () => writeFileSync(RECORDED_FILE, `${JSON.stringify(recorded, null, 1)}\n`)

const loadConfig = () => {
  const { house, scanners, spots } = readHouseDir(HOUSE_DIR)
  const fitted = fitDevices(house, scanners, spots, ids, recorded)
  const scannerKeys = scanners.map(s => keyOfEntity(s.entity))
  return {
    house, floors: house.floors, rooms: house.rooms, scanners, spots,
    footprint: boundsOf(house.rooms),
    reference: fitted.reference,
    calibrations: fitted.calibrations,
    fingerprints: fitted.fingerprints,
    matchers: Object.fromEntries(ids.map(id => [id, matchFingerprint(fitted.fingerprints[id], scannerKeys)])),
  }
}
// The view of the configuration for one device: its own calibration.
const configOf = (c, id) => ({ ...c, calibration: c.calibrations[id] })

const describe = c => ids.map(id => `${id} a=${c.calibrations[id].a} b=${c.calibrations[id].b}, `
  + `${c.fingerprints[id].length} spots${id === c.reference ? ' (reference)' : ''}`).join('; ')

const written = ensureHouseDir(HOUSE_DIR, CONFIG_DIR)
if (written.length) log(`wrote ${written.join(', ')} to ${HOUSE_DIR}`)
// The map card, served by Home Assistant from its www folder.
const WWW_DIR = process.env.WWW_DIR ?? '/homeassistant/www'
try {
  if (installCard(new URL(`../www/${CARD_FILE}`, import.meta.url), WWW_DIR)) log(`installed the map card as ${CARD_URL}`)
} catch (e) { log(`could not install the map card in ${WWW_DIR}: ${e.message}`) }
let config = loadConfig()
let houseVersion = versionOf(HOUSE_DIR)
log(`talisman_locator ${VERSION}: devices ${ids.join(', ')}, house ${HOUSE_DIR}, ${config.scanners.length} scanners, window ${windowSeconds}s, `
  + `filter ${useParticles ? `particle (${particleOpts.count}, ${particleOpts.walkSpeed} m/s)` : 'none'}, supervisor token ${TOKEN ? 'present' : 'MISSING'}`)
log(`calibration: ${describe(config)}`)

// --- state held by the shell, one entry per device ---
const fresh = id => ({
  window: [], latest: {}, cloud: initCloud(configOf(config, id), particleOpts), lastMap: null, lastMapAt: 0,
})
let devices = Object.fromEntries(ids.map(id => [id, fresh(id)]))
const update = (id, f) => { devices = { ...devices, [id]: f(devices[id]) } }
let lastTickAt = Date.now()
let allMap = { drawn: null, at: 0 }

// Reload the house files when one changes. A file that does not parse
// keeps the last good configuration, so a typo never stops the add-on.
// keepClouds: a new recording changes only the fit, not the house.
const refit = (why, keepClouds) => {
  try {
    config = loadConfig()
    if (!keepClouds) devices = Object.fromEntries(ids.map(id => [id, { ...devices[id], cloud: fresh(id).cloud }]))
    devices = Object.fromEntries(ids.map(id => [id, { ...devices[id], lastMap: null }]))
    allMap = { drawn: null, at: 0 }
    log(`${why}: ${config.scanners.length} scanners; calibration: ${describe(config)}`)
  } catch (e) {
    log(`could not reload ${HOUSE_DIR}, keeping the last good files: ${e.message}`)
  }
}
// A new device list: new entities, a fresh state for new devices, no
// entities for devices that left. Then a new Home Assistant connection
// backfills every device and reads its current distances.
const announceDevices = prev => {
  const gone = filter(b => !ids.includes(b.id), prev)
  if (client.connected) {
    forEach(b => forEach(publish, removalMessages(b.id)), gone)
    publishDiscovery()
  }
  log(`devices: ${ids.join(', ')}${gone.length ? ` (removed ${gone.map(b => b.id).join(', ')})` : ''}`)
  ha?.dispatchEvent(new Event('close'))
}
const reloadIfChanged = () => {
  const v = versionOf(HOUSE_DIR)
  if (v === houseVersion) return
  houseVersion = v
  let next = beacons
  try { next = readDeviceList() } catch (e) { log(`could not read ${DEVICES_FILE}, keeping the last good list: ${e.message}`) }
  const prev = beacons
  const changed = !sameDevices(next, prev)
  if (changed) {
    beacons = next
    ids = next.map(b => b.id)
    deviceOfEntity = beaconOfEntity(next)
    try { config = loadConfig() } catch (e) { log(`could not reload ${HOUSE_DIR}: ${e.message}`) }
    devices = Object.fromEntries(ids.map(id => [id, devices[id] ?? fresh(id)]))
  }
  refit(`reloaded ${HOUSE_DIR}`, false)
  if (changed) announceDevices(prev)
  // A new survey spot may need readings from the history.
  else if (haUp) recordMissing()
}
const choose = chooseRoom(options.fingerprint_threshold ?? 1.2)
const blend = blendPosition(options.fingerprint_threshold ?? 1.2)

const push = (entityId, state, t) => {
  const id = deviceOfEntity(entityId)
  if (!id) return
  const sample = { key: keyOfEntity(entityId), value: parseState(state), t }
  update(id, d => ({ ...d, window: addSample(sample)(d.window), latest: updateLatest(sample)(d.latest) }))
}

// --- MQTT ---
const supervisorGet = async path => {
  const res = await fetch(`http://${SUPERVISOR}${path}`, { headers: { Authorization: `Bearer ${TOKEN}` } })
  if (!res.ok) throw new Error(`supervisor ${path}: ${res.status} ${await res.text()}`)
  return (await res.json()).data
}

const mqttCreds = await supervisorGet('/services/mqtt')
const client = mqtt.connect({
  host: mqttCreds.host,
  port: mqttCreds.port,
  protocol: mqttCreds.ssl ? 'mqtts' : 'mqtt',
  username: mqttCreds.username,
  password: mqttCreds.password,
  will: { topic: ADDON_AVAILABILITY, payload: 'offline', retain: true },
})
const publish = ({ topic, payload, retain }) => client.publish(topic, payload, { retain })

const publishDiscovery = () => {
  forEach(publish, chain(b => [...discoveryMessages(b.id, VERSION, b.name), mapDiscovery(b.id, VERSION, b.name)], beacons))
  if (beacons.length > 1) publish(allMapDiscovery(VERSION))
  devices = Object.fromEntries(ids.map(id => [id, { ...devices[id], lastMap: null }]))
  allMap = { drawn: null, at: 0 }
}
client.on('connect', () => {
  log('mqtt connected')
  publishDiscovery()
  publish({ topic: ADDON_AVAILABILITY, payload: 'online', retain: true })
})
client.on('error', e => log('mqtt error', e.message))

// --- Home Assistant websocket ---
// Reconnect after any close or error, with backoff up to 60 s. A watchdog
// forces a reconnect when no event has come for 2 minutes (HA sends many
// state_changed events a minute, so silence means a dead connection).
let ha = null
let lastHaMessageAt = 0
let haUp = false
let recordMissing = () => {}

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
  // Results of commands that wait for an answer, by message id.
  const pending = new Map()
  const send = (msg, onResult) => {
    const n = id++
    if (onResult) pending.set(n, onResult)
    ws.send(JSON.stringify({ id: n, ...msg }))
    return n
  }
  const history = (entityIds, start, end, onResult) => send({
    type: 'history/history_during_period',
    start_time: new Date(start).toISOString(),
    ...(end ? { end_time: new Date(end).toISOString() } : {}),
    entity_ids: entityIds,
    minimal_response: true,
    no_attributes: true,
    include_start_time_state: true,
    significant_changes_only: false,
  }, onResult)
  const entitiesOf = beacon => config.scanners.map(s => entityOf(beacon)(keyOfEntity(s.entity)))

  // Backfill: run the particle filter over the last backfill_minutes of
  // each device's distances, so it starts warm.
  const backfill = beacon => history(entitiesOf(beacon), Date.now() - backfillMinutes * 60_000, null, msg => {
    if (!msg.success) {
      log(`backfill ${beacon} failed: ${msg.error?.message ?? 'no history'}`)
      return
    }
    const now = Date.now()
    const samples = historySamples(msg.result)
    const cfg = configOf(config, beacon)
    const back = replay({ config: cfg, opts: particleOpts, windowSeconds, intervalSeconds })(
      samples, now - backfillMinutes * 60_000, now, initCloud(cfg, particleOpts),
    )
    update(beacon, d => ({
      ...d, cloud: back.cloud, window: joinWindows(back.window, d.window), latest: joinLatest(back.latest, d.latest),
    }))
    const last = back.path.at(-1)
    log(`backfill ${beacon}: ${samples.length} readings over ${backfillMinutes} min, ${back.path.length} ticks`
      + (last ? `, now ${last.floor} (${last.x.toFixed(1)}, ${last.y.toFixed(1)}) spread ${last.spread.toFixed(2)} m` : ''))
  })

  // Survey spots with a window: take each device's readings from the history.
  recordMissing = () => {
    const missing = missingRecordings(config.spots, ids, recorded, Date.now())
    forEach(({ key, beacon, start, end }) => history(entitiesOf(beacon), start, end, msg => {
      const meds = msg.success ? mediansOfHistory(msg.result, start, end) : null
      recorded = addRecording(recorded, key, beacon, meds)
      try { saveRecorded() } catch (e) { log(`could not write ${RECORDED_FILE}: ${e.message}`) }
      log(`recorded ${key.split('|')[0]} for ${beacon}: ${meds ? `${Object.keys(meds).length} scanners` : 'no readings'}`)
      if (meds) refit('refitted', true)
    }), missing)
  }

  ws.addEventListener('message', ({ data }) => {
    lastHaMessageAt = Date.now()
    const msg = JSON.parse(data)
    if (msg.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: TOKEN }))
    else if (msg.type === 'auth_invalid') retry('auth invalid')
    else if (msg.type === 'auth_ok') {
      log('ha connected')
      attempt = 0
      haUp = true
      // Readings from before a disconnect are stale: start the windows again
      // from the states that get_states returns.
      devices = Object.fromEntries(ids.map(i => [i, { ...devices[i], window: [], latest: {} }]))
      if (useParticles && backfillMinutes > 0) forEach(backfill, ids)
      recordMissing()
      send({ type: 'get_states' }, res => {
        const now = Date.now()
        forEach(st => push(st.entity_id, st.state, now), filter(st => deviceOfEntity(st.entity_id), res.result ?? []))
      })
      send({ type: 'subscribe_events', event_type: 'state_changed' })
    } else if (msg.type === 'result' && pending.has(msg.id)) {
      const onResult = pending.get(msg.id)
      pending.delete(msg.id)
      onResult(msg)
    } else if (msg.type === 'event') {
      const { entity_id: eid, new_state: ns } = msg.event.data
      if (ns) push(eid, ns.state, Date.parse(ns.last_updated) || Date.now())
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
// One device: its window, median, particle step and estimate.
const tickDevice = (now, dt) => id => {
  const cfg = configOf(config, id)
  const d = devices[id]
  const window = prune(now, windowSeconds)(d.window)
  const meds = withHeld(d.latest, now, windowSeconds * 10)(medians(window))
  const cloud = useParticles ? stepCloud(cfg, particleOpts)(dt, buildReadings(cfg)(meds))(d.cloud) : d.cloud
  const solved = useParticles
    ? withParticles(cfg.rooms)(estimate(cfg)(meds), cloudSummary(cfg.floors, particleOpts)(cloud))
    : estimate(cfg)(meds)
  const fp = solved ? config.matchers[id](meds) : null
  const choice = solved ? choose(solved, fp) : null
  const est = solved ? blend(solved, fp, choice.floor) : null
  devices = { ...devices, [id]: { ...d, window, cloud } }
  const shown = est
    ? { ...est, room: choice.room, floor: choice.floor, cloud: useParticles ? sampleOf(80)(cloud) : [] }
    : null
  return { id, est, choice, fp, shown }
}

let sinceRecordCheck = 0
setInterval(() => {
  const now = Date.now()
  reloadIfChanged()
  const dt = (now - lastTickAt) / 1000
  lastTickAt = now
  const results = map(tickDevice(now, dt), ids)
  // A spot's window may end after the add-on started: look again every 5 minutes.
  sinceRecordCheck += dt
  if (haUp && sinceRecordCheck > 300) {
    sinceRecordCheck = 0
    recordMissing()
  }
  if (!client.connected) return
  // While HA data is missing, show the entities as unavailable, not a stale room.
  forEach(id => publish({ topic: topics(id).availability, payload: haUp ? 'online' : 'offline', retain: true }), ids)
  if (!haUp) return
  const hhmm = `${new Date(now).toISOString().slice(11, 16)} UTC`
  forEach(({ id, est, choice, fp, shown }) => {
    publish(stateMessage(id, est, now, choice, fp))
    // Redraw the map when the room or floor changes or the position moves
    // map_min_move metres (default 0: every new estimate), and at least
    // every 5 minutes so the caption time stays fresh.
    const d = devices[id]
    if (moved(d.lastMap, shown) || now - d.lastMapAt > 300_000) {
      const tone = beacons.find(b => b.id === id)?.tone ?? 0
      const svg = renderMap(config.house, config.scanners, shown && { ...shown, updated: hhmm }, { theme: mapTheme, tone, colours: colours() })
      publish({ topic: topics(id).map, payload: svg, retain: true })
      update(id, x => ({ ...x, lastMap: { est: shown }, lastMapAt: now }))
    }
  }, results)
  if (beacons.length > 1) {
    const anyMoved = results.some(r => moved(allMap.drawn && { est: allMap.drawn[r.id] ?? null }, r.shown))
    if (anyMoved || now - allMap.at > 300_000) {
      const ests = map(r => ({ ...beacons.find(b => b.id === r.id), est: r.shown }), results)
      publish({ topic: ALL_MAP, payload: renderMapAll(config.house, config.scanners, ests, hhmm, { theme: mapTheme, colours: colours() }), retain: true })
      allMap = { drawn: Object.fromEntries(results.map(r => [r.id, r.shown])), at: now }
    }
  }
}, intervalSeconds * 1000)

const stop = () => {
  forEach(id => publish({ topic: topics(id).availability, payload: 'offline', retain: true }), ids)
  publish({ topic: ADDON_AVAILABILITY, payload: 'offline', retain: true })
  client.end(false, {}, () => process.exit(0))
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)

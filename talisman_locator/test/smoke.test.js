// End-to-end: run src/main.js against a fake Supervisor (HTTP + HA websocket)
// and an in-process MQTT broker, then check what it publishes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createServer as createNet } from 'node:net'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { WebSocketServer } from 'ws'
import { Aedes } from 'aedes'
import mqtt from 'mqtt'

import { spots } from './support/example.js'
// The Talisman's readings at a spot of the example house, and the watch's: the same
// distances, 1.5x too far (a weaker sender on a wrist).
const statesOf = name => Object.entries(spots.find(s => s.name === name).medians).flatMap(([k, v]) => [
  { entity_id: `sensor.talisman_distance_to_${k}`, state: String(v), last_updated: new Date().toISOString() },
  { entity_id: `sensor.watch_distance_to_${k}`, state: String(v * 1.5), last_updated: new Date().toISOString() },
])
let states = statesOf('Living — couch')
// 10 minutes of the same readings, one every 10 s, as the history command returns them.
const historyOf = (sts, ids) => {
  const now = Date.now() / 1000
  return Object.fromEntries(sts.filter(st => ids.includes(st.entity_id))
    .map(st => [st.entity_id, Array.from({ length: 60 }, (_, i) => ({ s: st.state, lu: now - 600 + 10 * i }))]))
}
let historyAsked = 0

const listen = async server => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}

test('main publishes discovery and a Living estimate, then goes offline on SIGTERM', { timeout: 60_000 }, async () => {
  const broker = await Aedes.createBroker()
  const mqttServer = createNet(broker.handle)
  const mqttPort = await listen(mqttServer)

  const http = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ result: 'ok', data: { host: '127.0.0.1', port: mqttPort, ssl: false, username: 'u', password: 'p' } }))
  })
  const wss = new WebSocketServer({ noServer: true })
  let refuse = 0
  http.on('upgrade', (req, socket, head) => {
    if (refuse > 0) {
      refuse -= 1
      socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
      return
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req))
  })
  wss.on('connection', ws => {
    ws.send(JSON.stringify({ type: 'auth_required' }))
    ws.on('message', raw => {
      const m = JSON.parse(raw)
      if (m.type === 'auth') ws.send(JSON.stringify({ type: 'auth_ok' }))
      else if (m.type === 'get_states') ws.send(JSON.stringify({ id: m.id, type: 'result', success: true, result: [...states, { entity_id: 'light.x', state: 'on' }] }))
      else if (m.type === 'history/history_during_period') {
        historyAsked += 1
        assert.ok(m.entity_ids.includes('sensor.talisman_distance_to_living_lamp')
          || m.entity_ids.includes('sensor.watch_distance_to_living_lamp'))
        ws.send(JSON.stringify({ id: m.id, type: 'result', success: true, result: historyOf(states, m.entity_ids) }))
      } else if (m.type === 'subscribe_events') ws.send(JSON.stringify({ id: m.id, type: 'result', success: true, result: null }))
    })
  })
  const httpPort = await listen(http)

  const dir = mkdtempSync(join(tmpdir(), 'tl-'))
  writeFileSync(join(dir, 'options.json'), JSON.stringify({
    beacon: 'talisman', beacons: [{ beacon: 'watch', name: 'Watch' }], window_seconds: 60, interval_seconds: 2,
  }))

  const sub = mqtt.connect(`mqtt://127.0.0.1:${mqttPort}`)
  await once(sub, 'connect')
  const seen = {}
  sub.on('message', (topic, payload) => { seen[topic] = payload.toString() })
  await sub.subscribeAsync(['talisman_locator/#', 'homeassistant/#'])

  const child = spawn(process.execPath, ['src/main.js'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, SUPERVISOR_TOKEN: 't', SUPERVISOR_HOST: `127.0.0.1:${httpPort}`, CONFIG_DIR: dir, HOUSE_DIR: join(dir, 'house'), OPTIONS_FILE: join(dir, 'options.json') },
    stdio: 'inherit',
  })

  const waitFor = async (pred, tenths = 80) => {
    for (let i = 0; i < tenths && !pred(); i++) await new Promise(r => setTimeout(r, 100))
    return pred()
  }
  assert.ok(await waitFor(() => seen['talisman_locator/talisman/state']), 'no state message')
  // The first ticks can come before the backfill has placed the particles:
  // wait for the filter to settle in the Living room.
  assert.ok(await waitFor(() => JSON.parse(seen['talisman_locator/talisman/state']).room === 'Living', 150), 'never settled in the Living room')
  const state = JSON.parse(seen['talisman_locator/talisman/state'])
  assert.equal(state.room, 'Living')
  assert.equal(state.floor, '1F')
  assert.ok(historyAsked >= 1, 'no backfill request')
  assert.equal(seen['talisman_locator/talisman/availability'], 'online')
  assert.ok(seen['homeassistant/sensor/talisman_locator_talisman_room/config'])
  assert.ok(seen['homeassistant/image/talisman_locator_talisman_map/config'])
  assert.ok(seen['talisman_locator/talisman/map']?.startsWith('<svg'))
  assert.ok(seen['talisman_locator/talisman/map'].includes('class="here"'))
  assert.ok(['particle', 'blend', 'fingerprint'].includes(state.position_source), state.position_source)
  assert.ok(Number.isFinite(state.spread))
  assert.ok(seen['talisman_locator/talisman/map'].includes('class="pt"'))
  // The watch is a second device, with its own entities and the shared map.
  assert.ok(await waitFor(() => JSON.parse(seen['talisman_locator/watch/state'] ?? '{}').floor === '1F', 150), 'no watch state on 1F')
  assert.ok(seen['homeassistant/sensor/talisman_locator_watch_room/config'].includes('"name":"Watch locator"'))
  assert.ok(seen['homeassistant/image/talisman_locator_all_map/config'])
  assert.ok(await waitFor(() => seen['talisman_locator/map']?.includes('Watch: ')), 'no shared map')
  assert.equal(seen['talisman_locator/availability'], 'online')

  // A survey spot with only a window: the add-on takes the readings of the devices in `with`
  // from the history and keeps them in recorded.json.
  const spotsFile = join(dir, 'house', 'spots.yaml')
  const start = new Date(Date.now() - 300_000).toISOString()
  const end = new Date(Date.now() - 240_000).toISOString()
  writeFileSync(spotsFile, `${readFileSync(spotsFile, 'utf8')}  - name: Living survey\n    room: Living\n    truth: [7.5, 6, 0.6]\n    window: ['${start}', '${end}']\n    with: [talisman, watch]\n`)
  const recordedFile = join(dir, 'house', 'recorded.json')
  const recordedOk = () => {
    try {
      const r = JSON.parse(readFileSync(recordedFile, 'utf8'))[`Living survey|${start}/${end}`]
      return r?.talisman?.living_lamp > 0 && r?.watch?.living_lamp > r.talisman.living_lamp
    } catch { return false }
  }
  assert.ok(await waitFor(recordedOk, 80), 'survey spot not recorded')
  // HA restarts: the connection drops and the first two reconnects are refused
  // (as the Supervisor proxy does while Core starts). The add-on must keep
  // trying and pick up the new readings.
  states = statesOf('Bedroom — bed')
  refuse = 2
  delete seen['talisman_locator/talisman/state']
  for (const c of wss.clients) c.terminate()
  assert.ok(await waitFor(() => seen['talisman_locator/talisman/availability'] === 'offline'), 'not offline while HA is down')
  assert.ok(await waitFor(() => JSON.parse(seen['talisman_locator/talisman/state'] ?? '{}').room === 'Bedroom', 150), 'did not recover after HA restart')
  assert.equal(seen['talisman_locator/talisman/availability'], 'online')

  // The house files were written for the user to edit.
  assert.ok(readFileSync(join(dir, 'house', 'scanners.yaml'), 'utf8').includes('Living Lamp'))
  assert.ok(readFileSync(join(dir, 'house', 'spots.yaml'), 'utf8').includes('Living — couch'))

  child.kill('SIGTERM')
  await once(child, 'exit')
  assert.ok(await waitFor(() => seen['talisman_locator/talisman/availability'] === 'offline'), 'no offline message')

  await sub.endAsync()
  wss.close()
  http.close()
  mqttServer.close()
  broker.close()
})

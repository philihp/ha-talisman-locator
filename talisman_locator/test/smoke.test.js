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

const { spots } = JSON.parse(readFileSync(new URL('../calibration/spots.json', import.meta.url), 'utf8'))
const den = spots.find(s => s.room === 'Den')
const states = Object.entries(den.medians).map(([k, v]) => ({
  entity_id: `sensor.talisman_distance_to_${k}`, state: String(v), last_updated: new Date().toISOString(),
}))

const listen = async server => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}

test('main publishes discovery and a Den estimate, then goes offline on SIGTERM', { timeout: 20_000 }, async () => {
  const broker = await Aedes.createBroker()
  const mqttServer = createNet(broker.handle)
  const mqttPort = await listen(mqttServer)

  const http = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ result: 'ok', data: { host: '127.0.0.1', port: mqttPort, ssl: false, username: 'u', password: 'p' } }))
  })
  const wss = new WebSocketServer({ server: http, path: '/core/websocket' })
  wss.on('connection', ws => {
    ws.send(JSON.stringify({ type: 'auth_required' }))
    ws.on('message', raw => {
      const m = JSON.parse(raw)
      if (m.type === 'auth') ws.send(JSON.stringify({ type: 'auth_ok' }))
      else if (m.type === 'get_states') ws.send(JSON.stringify({ id: m.id, type: 'result', success: true, result: [...states, { entity_id: 'light.x', state: 'on' }] }))
      else if (m.type === 'subscribe_events') ws.send(JSON.stringify({ id: m.id, type: 'result', success: true, result: null }))
    })
  })
  const httpPort = await listen(http)

  const dir = mkdtempSync(join(tmpdir(), 'tl-'))
  writeFileSync(join(dir, 'options.json'), JSON.stringify({ beacon: 'talisman', window_seconds: 60, interval_seconds: 2 }))

  const sub = mqtt.connect(`mqtt://127.0.0.1:${mqttPort}`)
  await once(sub, 'connect')
  const seen = {}
  sub.on('message', (topic, payload) => { seen[topic] = payload.toString() })
  await sub.subscribeAsync(['talisman_locator/#', 'homeassistant/#'])

  const child = spawn(process.execPath, ['src/main.js'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, SUPERVISOR_TOKEN: 't', SUPERVISOR_HOST: `127.0.0.1:${httpPort}`, CONFIG_DIR: dir, OPTIONS_FILE: join(dir, 'options.json') },
    stdio: 'inherit',
  })

  const waitFor = async pred => {
    for (let i = 0; i < 80 && !pred(); i++) await new Promise(r => setTimeout(r, 100))
    return pred()
  }
  assert.ok(await waitFor(() => seen['talisman_locator/talisman/state']), 'no state message')
  const state = JSON.parse(seen['talisman_locator/talisman/state'])
  assert.equal(state.room, 'Den')
  assert.equal(state.floor, '1F')
  assert.equal(seen['talisman_locator/talisman/availability'], 'online')
  assert.ok(seen['homeassistant/sensor/talisman_locator_talisman_room/config'])
  assert.ok(seen['homeassistant/image/talisman_locator_talisman_map/config'])
  assert.ok(seen['talisman_locator/talisman/map']?.startsWith('<svg'))
  assert.ok(seen['talisman_locator/talisman/map'].includes('class="here"'))
  // The default house files were copied for the user to edit.
  assert.ok(JSON.parse(readFileSync(join(dir, 'scanners.json'), 'utf8')).scanners.length > 0)

  child.kill('SIGTERM')
  await once(child, 'exit')
  assert.ok(await waitFor(() => seen['talisman_locator/talisman/availability'] === 'offline'), 'no offline message')

  await sub.endAsync()
  wss.close()
  http.close()
  mqttServer.close()
  broker.close()
})

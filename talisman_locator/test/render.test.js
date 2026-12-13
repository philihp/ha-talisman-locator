import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { renderMap } from '../src/render.js'
import { mergeHouse } from '../src/locate.js'

import { house, scanners } from './support/example.js'

test('renderMap draws every room, the scanners and the beacon', () => {
  const svg = renderMap(house, scanners, { room: 'Living', floor: '1F', position: [7.5, 6, 0.6], updated: '00:44' })
  assert.ok(svg.startsWith('<svg xmlns='))
  assert.equal((svg.match(/<polygon class="(?:teal|gray|out|here)"/g) || []).length, house.rooms.length)
  assert.equal((svg.match(/class="here"/g) || []).length, 1)
  assert.ok(svg.includes('Living · 1F · 00:44'))
  assert.ok(svg.includes('<ellipse class="pin"'))
  assert.ok(svg.includes('class="ts on"'))
  assert.ok(svg.includes('prefers-color-scheme:dark'))
  // No hard-coded fills outside the style block, so dark mode reaches everything.
  assert.ok(!/<(?:polygon|circle|rect)[^>]*fill="#/.test(svg))
  writeFileSync('/tmp/talisman_map_test.svg', svg)
})

test('renderMap with no estimate has no marker and says so', () => {
  const svg = renderMap(house, scanners, null)
  assert.ok(!svg.includes('class="here"'))
  assert.ok(!svg.includes('class="pin"'))
  assert.ok(svg.includes('Not heard by any scanner'))
})

test('mergeHouse keeps user values and fills missing keys from defaults', () => {
  const user = { floors: house.floors, rooms: [{ name: 'Office', floor: '2F', poly: [[0, 0], [1, 0], [1, 1]] }] }
  const m = mergeHouse(house, user)
  assert.deepEqual(m.footprint, house.footprint)
  assert.deepEqual(m.rooms[0].poly, [[0, 0], [1, 0], [1, 1]])
  assert.deepEqual(m.rooms[0].labelAt, [8.5, 2])
})

test('the marker is drawn inside the layer of its own floor', () => {
  const svg = renderMap(house, scanners, { room: 'Living', floor: '1F', position: [7.5, 6, 0.6] })
  const groups = svg.split('<g>').slice(1)
  const withPin = groups.findIndex(g => g.includes('class="pin"'))
  assert.ok(groups[withPin].includes('>1F</text>'))
})

test('renderMapAll draws a pin per device in its own colour, with a key line each', async () => {
  const { renderMapAll } = await import('../src/render.js')
  const est = (floor, room, position) => ({ floor, room, position, cloud: [{ floor, x: position[0], y: position[1] }] })
  const svg = renderMapAll(house, scanners, [
    { name: 'Talisman', tone: 0, est: est('1F', 'Living', [7.5, 6, 0.6]) },
    { name: 'Watch', tone: 1, est: est('2F', 'Office', [8.5, 2, 4]) },
    { name: 'Phone', tone: 2, est: null },
  ], '08:00 UTC')
  assert.ok(svg.includes('class="pin"'))
  assert.ok(svg.includes('class="pin pin1"'))
  assert.ok(svg.includes('class="pt pt1"'))
  assert.ok(!svg.includes('pin2'.concat('"')))
  assert.ok(svg.includes('Watch: Office · 2F'))
  assert.ok(svg.includes('Phone: not heard'))
  assert.ok(svg.includes('class="here1"'))
})

test('map_rotation 180 turns the house around: the far corner comes to the top', async () => {
  const { turnHouse, turnPoint } = await import('../src/render.js')
  assert.deepEqual(turnPoint(180, { w: 14, d: 7.2 })([12, 5, 1]), [2, 7.2 - 5, 1])
  assert.deepEqual(turnPoint(90, { w: 14, d: 7.2 })([12, 5]), [2.2, 12])
  // The example house is 10 m x 8 m.
  const marks = [{ floor: '1F', room: 'Living', position: [8, 5, 1], cloud: [{ floor: '1F', x: 8, y: 5 }] }]
  const turned = turnHouse({ ...house, map_rotation: 180 }, scanners, marks)
  assert.deepEqual(turned.marks[0].position.map(v => +v.toFixed(6)), [2, 3, 1])
  assert.deepEqual([turned.marks[0].cloud[0].x, +turned.marks[0].cloud[0].y.toFixed(6)], [2, 3])
  const living = turned.house.rooms.find(r => r.name === 'Living')
  assert.ok(living.poly.every(([x, y]) => x <= 10 && y <= 8 && x >= 0 && y >= 0))
  assert.equal(turnHouse({ ...house, map_rotation: 0 }, scanners, marks).marks, marks)
  // The drawing changes, and still has every room.
  const flat = renderMap({ ...house, map_rotation: 0 }, scanners, null)
  const turnedSvg = renderMap({ ...house, map_rotation: 180 }, scanners, null)
  assert.notEqual(flat, turnedSvg)
  assert.equal((turnedSvg.match(/<polygon class="(teal|gray|out)"/g) ?? []).length, (flat.match(/<polygon class="(teal|gray|out)"/g) ?? []).length)
})

test('the frame is cut to the drawing: every room corner is inside the viewBox', () => {
  for (const rot of [0, 180]) {
    const svg = renderMap({ ...house, map_rotation: rot }, scanners, null)
    const [x0, y0, w, h] = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number)
    const xy = [...svg.matchAll(/<polygon class="(?:teal|gray|out)" points="([^"]+)"/g)]
      .flatMap(m => m[1].split(' ').map(p => p.split(',').map(Number)))
    assert.ok(xy.length > 0)
    assert.ok(xy.every(([x, y]) => x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h), `rotation ${rot}`)
    // No more than a small margin on the right: a phone needs the width for the rooms.
    assert.ok(x0 + w - Math.max(...xy.map(p => p[0])) <= 20)
    assert.ok(w < 600)
  }
})

test('floorGap: the floor above just touches the floor below, with no overlap', async () => {
  const { floorGap } = await import('../src/render.js')
  const square = (x, y, s) => [{ poly: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]] }]
  // Same square: the gap is its whole screen height (2 * 14 px per metre on the
  // diagonal) plus the 11 px slab.
  assert.equal(floorGap(square(0, 0, 1), square(0, 0, 1)), 2 * 14 + 11)
  // A small room above the far corner of a big floor needs less gap than the
  // whole big floor: only the part right under it counts.
  const big = square(0, 0, 4)
  const small = square(0, 0, 1)
  assert.ok(floorGap(big, small) < floorGap(big, big))
  assert.ok(floorGap(big, small) > 0)
  // Floors that do not share any screen x need no gap.
  assert.equal(floorGap(square(0, 0, 1), square(10, 0, 1)), 0)
})

test('a room label is the short name on the map', () => {
  const labelled = { ...house, rooms: house.rooms.map(r => (r.name === 'Office' ? { ...r, label: 'Study nook' } : r)) }
  const svg = renderMap(labelled, scanners, null)
  assert.ok(svg.includes('>Study nook</text>'))
  assert.ok(!svg.includes('>Office</text>'))
})

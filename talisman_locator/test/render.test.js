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

test('renderMap draws the device in its own colour', () => {
  const svg = renderMap(house, scanners, { room: 'Living', floor: '1F', position: [7.5, 6, 0.6] }, { tone: 3 })
  assert.ok(svg.includes('class="pin pin3"'))
  assert.ok(svg.includes('class="halo halo3"'))
  assert.ok(svg.includes('class="here3"'))
  assert.ok(!svg.includes('class="pin"'))
})

test('every device colour has its pin, cloud, room and key styles in light and dark', () => {
  const svg = renderMap(house, scanners, null)
  const style = svg.slice(0, svg.indexOf('</style>'))
  for (const t of [1, 2, 3, 4]) {
    for (const c of [`.pin${t}{`, `.halo${t}{`, `.pt${t}{`, `.here${t}{`, `.k${t}{`]) assert.ok(style.includes(c), c)
    // The dark palette repeats the cloud and the room of each colour.
    assert.equal(style.split(`.here${t}{`).length - 1, 3, `.here${t}: light once, dark twice (media query and data-theme)`)
  }
})

test('a device with its own #rrggbb colour gets that colour on the map', async () => {
  const { shadesOf } = await import('../src/colours.js')
  const svg = renderMap(house, scanners, { room: 'Living', floor: '1F', position: [7.5, 6, 0.6] },
    { tone: 1, colours: [shadesOf('#D85A30'), shadesOf('#123456')], theme: 'light' })
  assert.ok(svg.includes('class="pin pin1"'))
  assert.ok(svg.includes('.pin1{fill:#123456}'))
  assert.ok(!svg.includes('.pin2{'))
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

test('labelGap: the floor above may overlap the floor below, but not its labels', async () => {
  const { labelGap } = await import('../src/render.js')
  const square = (x, y, s, name = 'A') => [{ name, poly: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]] }]
  // A label at the centre of a 4 m square: the 4 m square above must stop
  // 3 px above the top of the text (the text is 9 px over its point).
  // On screen, a metre along x or y is 14 px down. The bottom corner of the
  // square above is (4 + 4) * 14 px below its origin, plus the 11 px slab.
  // The label point is (2 + 2) * 14 px below the origin of the floor below.
  assert.equal(labelGap(square(0, 0, 4), square(0, 0, 4)), 8 * 14 + 11 + 3 - (4 * 14 - 9))
  // This is less than the gap at which the two floors just touch.
  assert.ok(labelGap(square(0, 0, 4), square(0, 0, 4)) < 8 * 14 + 11)
  // A floor with no labels needs no gap, nor does a floor above that misses them.
  assert.equal(labelGap([{ ...square(0, 0, 4)[0], label: false }], square(0, 0, 4)), 0)
  assert.equal(labelGap(square(0, 0, 1), square(10, 0, 1)), 0)
})

test('stackGap: the floor above covers a strip of the given depth, but no label', async () => {
  const { floorGap, stackGap } = await import('../src/render.js')
  const plain = sq => [{ name: 'A', label: false, poly: [[0, 0], [sq, 0], [sq, sq], [0, sq]] }]
  // Two 4 m squares touch at a gap of 8 * 14 + 11 px. A 0.9 m strip is
  // 2 * 14 * 0.9 px high on screen.
  assert.equal(floorGap(plain(4), plain(4)), 8 * 14 + 11)
  assert.equal(stackGap(plain(4), plain(4), 0.9), 8 * 14 + 11 - 2 * 14 * 0.9)
  assert.equal(stackGap(plain(4), plain(4), 0), 8 * 14 + 11)
  // A bad value: the default for a missing or non-number one, 0 for a negative one.
  assert.equal(stackGap(plain(4), plain(4)), stackGap(plain(4), plain(4), 0.9))
  assert.equal(stackGap(plain(4), plain(4), 'lots'), stackGap(plain(4), plain(4), 0.9))
  assert.equal(stackGap(plain(4), plain(4), -2), 8 * 14 + 11)
  // A label in the middle of the floor below wins over a deep overlap.
  const named = [{ ...plain(4)[0], label: undefined }]
  const { labelGap } = await import('../src/render.js')
  assert.equal(stackGap(named, plain(4), 3), labelGap(named, plain(4)))
})

test('every room label stays clear of the floors above it', () => {
  for (const rot of [0, 90, 180, 270]) {
    const svg = renderMap({ ...house, map_rotation: rot }, scanners, null)
    const groups = svg.split('<g>').slice(1)
    const polysOf = g => [...g.matchAll(/<polygon class="(?:teal|gray|out|here\d?)" points="([^"]+)"/g)]
      .map(m => m[1].split(' ').map(p => p.split(',').map(Number)))
    const labelsOf = g => [...g.matchAll(/<text class="ts[^"]*" x="([^"]+)" y="([^"]+)"/g)].map(m => [+m[1], +m[2]])
    // A point is inside a convex polygon when it is on the same side of every edge.
    const inside = ([x, y]) => poly => {
      const sides = poly.map(([x1, y1], k) => {
        const [x2, y2] = poly[(k + 1) % poly.length]
        return Math.sign((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1))
      })
      return sides.every(v => v >= 0) || sides.every(v => v <= 0)
    }
    groups.forEach((g, i) => labelsOf(g).forEach(pt => {
      const above = groups.slice(i + 1).flatMap(polysOf)
      assert.ok(!above.some(inside(pt)), `rotation ${rot}: label at ${pt} is covered`)
    }))
  }
})

test('map_theme: light and dark fix the colours, auto follows the device', async () => {
  const { styleOf } = await import('../src/render.js')
  assert.ok(styleOf('auto').includes('@media (prefers-color-scheme:dark){'))
  assert.ok(!styleOf('light').includes('#1F1F1E'))
  assert.ok(styleOf('dark').includes('.bg{fill:#1F1F1E}') && !styleOf('dark').includes('@media'))
  assert.ok(renderMap(house, scanners, null, { theme: 'dark' }).includes('.bg{fill:#1F1F1E}'))
})

test('map_theme auto: data-theme on the svg wins over the device', async () => {
  const { styleOf } = await import('../src/render.js')
  const css = styleOf('auto')
  assert.ok(css.includes('@media (prefers-color-scheme:dark){svg:not([data-theme=light]) .bg{fill:#1F1F1E}'))
  assert.ok(css.includes('}svg[data-theme=dark] .bg{fill:#1F1F1E}'))
  // Every dark rule is scoped: no bare dark rule is left in the sheet.
  const rules = css.replace(/<\/?style>/g, '').split('}').filter(r => r.includes('#1F1F1E'))
  assert.ok(rules.every(r => /svg(:not\(\[data-theme=light\]\)|\[data-theme=dark\]) /.test(r)))
})

test('a room label is the short name on the map', () => {
  const labelled = { ...house, rooms: house.rooms.map(r => (r.name === 'Office' ? { ...r, label: 'Study nook' } : r)) }
  const svg = renderMap(labelled, scanners, null)
  assert.ok(svg.includes('>Study nook</text>'))
  assert.ok(!svg.includes('>Office</text>'))
})

// Isometric SVG of the house with the beacon on it. Pure: data in, string out.
// Floors are stacked bottom (first in rooms.json) to top. All colours are CSS
// classes with a light palette and a prefers-color-scheme: dark palette, so
// the picture follows the light or dark mode of the device that shows it.
import { addIndex, filter, join, keys, map, max, min, reduce, sortBy } from 'ramda'

const mapIndexed = addIndex(map)
const S = 28
const C = Math.cos(Math.PI / 6) * S
const H = 0.5 * S
const OX = 240
const SLAB = 11
const FLOOR_GAP = 185
const WIDTH = 680

const P = (u, v, oy) => [OX + (u - v) * C, oy + (u + v) * H]
const pts = join(' ')
const pointsOf = ps => pts(map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`, ps))
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const STYLE = '<style>'
  + '.bg{fill:#F1EFE8}.s1{fill:#5F5E5A}.s2{fill:#888780}'
  + '.teal{fill:#9FE1CB;stroke:#0F6E56}.gray{fill:#D3D1C7;stroke:#5F5E5A}'
  + '.out{fill:#ffffff;fill-opacity:.5;stroke:#5F5E5A;stroke-dasharray:4 3}'
  + '.here{fill:#F5C4B3;stroke:#993C1D;stroke-width:1.5}'
  + '.dot{fill:#085041;stroke:#ffffff}.pin{fill:#D85A30;stroke:#ffffff}.halo{fill:#D85A30;fill-opacity:.25}'
  + '.ts{font:12px sans-serif;fill:#444441}.th{font:600 14px sans-serif;fill:#2C2C2A}'
  + '.tb{font:600 15px sans-serif;fill:#2C2C2A}'
  + '@media (prefers-color-scheme:dark){'
  + '.bg{fill:#1F1F1E}.s1{fill:#2C2C2A}.s2{fill:#444441}'
  + '.teal{fill:#0F5444;stroke:#5DCAA5}.gray{fill:#3A3A38;stroke:#888780}'
  + '.out{fill:#2C2C2A;stroke:#888780}'
  + '.here{fill:#712B13;stroke:#F0997B}'
  + '.dot{fill:#9FE1CB;stroke:#1F1F1E}.pin{stroke:#1F1F1E}'
  + '.ts{fill:#D3D1C7}.th,.tb{fill:#F1EFE8}}'
  + '</style>'

const bbox = poly => ({
  minX: reduce(min, Infinity, map(p => p[0], poly)),
  maxX: reduce(max, -Infinity, map(p => p[0], poly)),
  minY: reduce(min, Infinity, map(p => p[1], poly)),
  maxY: reduce(max, -Infinity, map(p => p[1], poly)),
})

// Label point: the room's own `labelAt` if set, else the bounding-box centre.
const labelPoint = r => {
  if (r.labelAt) return r.labelAt
  const b = bbox(r.poly)
  return [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2]
}

const SHORT = { 'Guest Bath': 'Guest bath', 'Primary Bath': 'P. bath' }

// Outline of all indoor rooms of the bottom floor, used for the slab sides.
const slab = (footprint, oy) => {
  const n = footprint.length
  const area = reduce((a, i) => a + footprint[i][0] * footprint[(i + 1) % n][1] - footprint[(i + 1) % n][0] * footprint[i][1], 0, [...Array(n).keys()])
  return mapIndexed(([u1, v1], i) => {
    const [u2, v2] = footprint[(i + 1) % n]
    const [nu, nv] = area > 0 ? [v2 - v1, -(u2 - u1)] : [-(v2 - v1), u2 - u1]
    if (nu + nv <= 0) return ''
    const a = P(u1, v1, oy)
    const b = P(u2, v2, oy)
    const cls = nu > 0 ? 's1' : 's2'
    return `<polygon class="${cls}" points="${pointsOf([a, b, [b[0], b[1] + SLAB], [a[0], a[1] + SLAB]])}"/>`
  }, footprint).join('')
}

// house: { floors, rooms, scannerRooms, footprint }, scanners, est (or null)
export const renderMap = ({ floors, rooms, scannerRooms = [], footprint }, scanners, est) => {
  const order = sortBy(f => floors[f].floorZ, keys(floors))
  const top = 40
  const oyOf = f => top + FLOOR_GAP * (order.length - 1 - order.indexOf(f))
  const height = oyOf(order[0]) + Math.round((14 + 7.2) * H) + SLAB + 64

  const floorGroup = f => {
    const oy = oyOf(f)
    const here = r => est && est.floor === f && est.room === r.name
    const rs = filter(r => r.floor === f, rooms)
    const shapes = map(r => {
      const cls = here(r) ? 'here' : r.kind === 'outside' ? 'out' : scannerRooms.includes(r.name) ? 'teal' : 'gray'
      return `<polygon class="${cls}" points="${pointsOf(map(([u, v]) => P(u, v, oy), r.poly))}" stroke-width="0.5"/>`
    }, rs).join('')
    const labels = map(r => {
      const [x, y] = P(...labelPoint(r), oy)
      return `<text class="ts" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="central">${esc(SHORT[r.name] ?? r.name)}</text>`
    }, filter(r => r.label !== false, rs)).join('')
    const dots = map(s => {
      const [x, y] = P(s.x, s.y, oy)
      return `<circle class="dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" stroke-width="1.2"/>`
    }, filter(s => s.floor === f && s.x != null, scanners)).join('')
    const [lx, ly] = P(0, 7.2, oy)
    const name = `<text class="th" x="${(lx - 12).toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="end" dominant-baseline="central">${esc(f)}</text>`
    return `<g>${footprint ? slab(footprint, oy) : ''}${shapes}${labels}${dots}${name}</g>`
  }

  const marker = est && est.position && floors[est.floor] ? (() => {
    const [x, y] = P(est.position[0], est.position[1], oyOf(est.floor))
    return `<circle class="halo" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="14"/>`
      + `<circle class="pin" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" stroke-width="2"/>`
  })() : ''

  const caption = est
    ? `${esc(est.room ?? 'unknown')} · ${esc(est.floor)}${est.updated ? ` · ${esc(est.updated)}` : ''}`
    : 'Not heard by any scanner'

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">`
    + `${STYLE}<rect class="bg" width="${WIDTH}" height="${height}" rx="16"/>`
    + `<text class="tb" x="${WIDTH - 24}" y="34" text-anchor="end">${caption}</text>`
    + `${map(floorGroup, order).join('')}${marker}</svg>`
}

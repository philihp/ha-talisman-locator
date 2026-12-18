// Isometric SVG of the house with the beacon on it. Pure: data in, string out.
// Floors are stacked bottom (first in rooms.yaml) to top. All colours are CSS
// classes with a light palette and a dark palette (see styleOf), so
// the picture follows the light or dark mode of the device that shows it.
import { addIndex, chain, filter, identity, join, keys, map, max, min, range, reduce, sortBy } from 'ramda'
import { DEFAULT_COLOURS } from './colours.js'

const mapIndexed = addIndex(map)
const S = 28
const C = Math.cos(Math.PI / 6) * S
const H = 0.5 * S
const OX = 240
const SLAB = 11
// The frame is cut to the drawing, so that a narrow screen (a phone shows the
// picture about 360 px wide) does not spend its width on empty margins.
const PAD = 14
const FLOOR_LABEL = 30
const MIN_WIDTH = 360
const LINE = 21

const P = (u, v, oy) => [OX + (u - v) * C, oy + (u + v) * H]
const pts = join(' ')
const pointsOf = ps => pts(map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`, ps))
// A circle of radius r metres lying flat on a floor, as an ellipse. The
// projection matrix [[C, -C], [H, H]] maps the unit circle to an ellipse
// with axes C*sqrt(2) and H*sqrt(2), aligned with the screen axes.
const flatCircle = (cls, [u, v], r, oy, extra = '') => {
  const [x, y] = P(u, v, oy)
  return `<ellipse class="${cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}"`
    + ` rx="${(r * C * Math.SQRT2).toFixed(1)}" ry="${(r * H * Math.SQRT2).toFixed(1)}"${extra}/>`
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Colours of the house. The device colours are not here: deviceCss makes
// them from each device's shades (colours.js).
const LIGHT = ''
  + '.bg{fill:#F1EFE8}.s1{fill:#5F5E5A}.s2{fill:#888780}'
  + '.teal{fill:#9FE1CB;stroke:#0F6E56}.gray{fill:#D3D1C7;stroke:#5F5E5A}'
  + '.out{fill:#ffffff;fill-opacity:.5;stroke:#5F5E5A;stroke-dasharray:4 3}'
  + '.dot{fill:#085041;stroke:#ffffff}.pin{stroke:#ffffff}.halo{fill-opacity:.25}'
  + '.tk{font:15px sans-serif;fill:#444441}'
  + '.ts{font:15px sans-serif;fill:#444441}.ts.on{font-weight:700;fill:#712B13}.th{font:600 17px sans-serif;fill:#2C2C2A}'
  + '.tb{font:600 17px sans-serif;fill:#2C2C2A}'
// Dark colours. They only override the light ones.
const DARK = ''
  + '.bg{fill:#1F1F1E}.s1{fill:#2C2C2A}.s2{fill:#444441}'
  + '.teal{fill:#0F5444;stroke:#5DCAA5}.gray{fill:#3A3A38;stroke:#888780}'
  + '.out{fill:#2C2C2A;stroke:#888780}'
  + '.dot{fill:#9FE1CB;stroke:#1F1F1E}.pin{stroke:#1F1F1E}.tk{fill:#D3D1C7}'
  + '.ts{fill:#D3D1C7}.ts.on{fill:#F5C4B3}.th,.tb{fill:#F1EFE8}'

// The classes of one device colour (tone t): pin, halo, particles, room and
// key. Tone 0 uses the plain class names ('pin'), tone 1 'pin1', and so on.
const toneLight = (c, t) => {
  const s = t ? String(t) : ''
  return `.pin${s}{fill:${c.pin}}.halo${s}{fill:${c.pin}}.pt${s}{fill:${c.cloud};fill-opacity:.45}`
    + `.here${s}{fill:${c.room};stroke:${c.edge}}.k${t}{fill:${c.pin}}`
}
const toneDark = (c, t) => {
  const s = t ? String(t) : ''
  return `.pt${s}{fill:${c.darkCloud}}.here${s}{fill:${c.darkRoom};stroke:${c.darkEdge}}`
}
const deviceCss = (tone, colours) => mapIndexed((c, t) => tone(c, t), colours).join('')

// Puts a selector in front of each rule of a style sheet: 'a{x}b{y}' with
// 'p' becomes 'p a{x}p b{y}'.
const scoped = prefix => css => css.replace(/(^|\})([^{}]+)\{/g, (_, end, sel) => `${end}${prefix} ${sel}{`)

// theme: 'auto' follows the dark mode of the device (prefers-color-scheme),
// 'light' and 'dark' fix the colours. An <img> does not always see the dark
// mode of the page around it (the Home Assistant app shows the image light
// after a refresh). So with 'auto', data-theme="dark" or "light" on the <svg>
// wins over the device: the map card (www/talisman-map-card.js) puts the
// SVG in the page and sets data-theme from the dark mode of Home Assistant.
export const styleOf = (theme, colours = DEFAULT_COLOURS) => {
  const light = LIGHT + deviceCss(toneLight, colours)
  const dark = DARK + deviceCss(toneDark, colours)
  return `<style>${light}${
    theme === 'dark' ? dark
      : theme === 'light' ? ''
        : `@media (prefers-color-scheme:dark){${scoped('svg:not([data-theme=light])')(dark)}}${scoped('svg[data-theme=dark]')(dark)}`}</style>`
}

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

// Suffix of the CSS classes for a device's tone: '' for 0, then '1', '2', ...
const sfx = tone => (tone ? String(tone) : '')
// 'pin' for tone 0, 'pin pin1' for tone 1: the base class plus the tone's colours.
const toned = (base, tone) => (tone ? `${base} ${base}${tone}` : base)

// Turn the house around before drawing, so the drawing shows it from
// another corner. `map_rotation` in rooms.yaml: 0, 90, 180 or 270 degrees.
// 180 puts the far corner (largest x and y) at the top. Every coordinate
// turns: rooms, labels, scanners, pins and particles; the text does not.
const extentOf = rooms => {
  const pts = chain(r => r.poly, rooms)
  return { w: reduce(max, 0, map(p => p[0], pts)), d: reduce(max, 0, map(p => p[1], pts)) }
}

export const turnPoint = (deg, { w, d }) => ([x, y, ...rest]) => {
  if (deg === 90) return [d - y, x, ...rest]
  if (deg === 180) return [w - x, d - y, ...rest]
  if (deg === 270) return [y, w - x, ...rest]
  return [x, y, ...rest]
}

const turnXY = t => o => {
  const [x, y] = t([o.x, o.y])
  return { ...o, x, y }
}

export const turnHouse = (house, scanners, marks) => {
  const deg = ((Number(house.map_rotation) || 0) % 360 + 360) % 360
  if (deg === 0) return { house, scanners, marks }
  const t = turnPoint(deg, extentOf(house.rooms))
  return {
    house: {
      ...house,
      rooms: map(r => ({ ...r, poly: map(t, r.poly), ...(r.labelAt ? { labelAt: t(r.labelAt) } : {}) }), house.rooms),
      ...(house.footprint ? { footprint: map(t, house.footprint) } : {}),
    },
    scanners: map(s => (s.x == null ? s : turnXY(t)(s)), scanners),
    marks: map(m => ({
      ...m,
      ...(m.position ? { position: t(m.position) } : {}),
      ...(m.cloud ? { cloud: map(turnXY(t), m.cloud) } : {}),
    }), marks),
  }
}

// --- floor stacking ---
// Each floor is drawn as its room polygons plus the slab below them. A floor
// above covers a strip along the back edges of the floor below (stackGap),
// but never one of its room labels (labelGap).
// Screen edges of the isometric polygons are never vertical, so the top and
// bottom of a floor at a screen x are piecewise linear, and the worst x is
// always at a corner. All in screen units, with the floor at oy = 0.

// [top, bottom] of a polygon at screen x, or null when x misses it.
const spanAt = x => poly => {
  const ys = chain(i => {
    const [x1, y1] = poly[i]
    const [x2, y2] = poly[(i + 1) % poly.length]
    if (x1 === x2 || x < Math.min(x1, x2) || x > Math.max(x1, x2)) return []
    return [y1 + ((x - x1) * (y2 - y1)) / (x2 - x1)]
  }, [...poly.keys()])
  return ys.length ? [reduce(min, Infinity, ys), reduce(max, -Infinity, ys)] : null
}

// Screen polygons of one floor's rooms.
const screenPolys = rooms => map(r => map(([u, v]) => P(u, v, 0), r.poly), rooms)

// [top, bottom] of a floor at screen x (bottom includes the slab), or null.
const floorSpanAt = polys => x => {
  const spans = filter(Boolean, map(spanAt(x), polys))
  return spans.length
    ? [reduce(min, Infinity, map(s => s[0], spans)), reduce(max, -Infinity, map(s => s[1], spans)) + SLAB]
    : null
}


// The gap (screen y) at which the floor above just touches the floor below.
export const floorGap = (below, above) => {
  const lower = screenPolys(below)
  const upper = screenPolys(above)
  const xs = map(p => p[0], chain(identity, [...lower, ...upper]))
  const need = filter(Number.isFinite, map(x => {
    const l = floorSpanAt(lower)(x)
    const u = floorSpanAt(upper)(x)
    return l && u ? u[1] - l[0] : NaN
  }, xs))
  return need.length ? reduce(max, 0, need) : 0
}

// Metres of the floor below that the floor above covers, along its back edges.
export const DEFAULT_OVERLAP = 0.9

// How far one floor sits below another: the touching gap less the overlap,
// so that the floor above covers a strip `overlap` metres deep along the back
// edges of the floor below. An edge of the plan runs at a slope of H / C on
// screen, so a strip d metres deep across it is 2 * H * d px high. The room
// names of the floor below always stay clear (labelGap).
// A missing or bad overlap (not a number, or below 0) uses the default or 0.
const overlapOf = v => (typeof v === 'number' && Number.isFinite(v) ? max(0, v) : DEFAULT_OVERLAP)
export const stackGap = (below, above, overlap) =>
  max(floorGap(below, above) - 2 * H * overlapOf(overlap), labelGap(below, above))


// The room labels of a floor as screen boxes { x1, x2, top }, with the floor
// at oy = 0. A 15 px sans-serif letter is about 8.5 px wide; the text is
// centred on its point.
const CHAR = 8.5
const TEXT_HALF = 9
// Room left clear between a label and the floor above it.
const LABEL_CLEAR = 3
const labelBoxes = rooms => map(r => {
  const [x, y] = P(...labelPoint(r), 0)
  const half = (CHAR * String(r.label ?? r.name).length) / 2
  return { x1: x - half, x2: x + half, top: y - TEXT_HALF }
}, filter(r => r.label !== false, rooms))

// The gap (screen y) between a lower floor and a floor above it at which the
// upper floor may cover the lower one, but no room label of the lower floor.
// The bottom of the upper floor is piecewise linear in x, so the worst x is
// an end of a label or a corner of the upper floor inside it.
export const labelGap = (below, above) => {
  const upper = screenPolys(above)
  const corners = map(p => p[0], chain(identity, upper))
  const need = chain(({ x1, x2, top }) => {
    const xs = [x1, x2, ...filter(x => x > x1 && x < x2, corners)]
    return filter(Number.isFinite, map(x => {
      const u = floorSpanAt(upper)(x)
      return u ? u[1] + LABEL_CLEAR - top : NaN
    }, xs))
  }, labelBoxes(below))
  return reduce(max, 0, need)
}

// marks: [{ floor, room, position, cloud?, tone?, name? }], caption: string,
// key: [{ name, tone, text }] (a line per device under the caption, or empty).
const draw = (house0, scanners0, marks0, caption, key = [], theme = 'auto', colours = DEFAULT_COLOURS) => {
  const { house, scanners, marks } = turnHouse(house0, scanners0, marks0)
  const { floors, rooms, scannerRooms = [], footprint } = house
  const { w, d } = extentOf(rooms)
  const order = sortBy(f => floors[f].floorZ, keys(floors))
  const top = 44 + LINE * key.length
  // The top floor sits at `top`. Each floor below sits so that each floor
  // above covers only a strip along its back edges (map_overlap, in metres)
  // and none of its room names.
  const roomsOf = f => filter(r => r.floor === f, rooms)
  const oys = reduce(
    (acc, i) => ({
      ...acc,
      [order[i]]: reduce(max, top, map(
        j => acc[order[j]] + stackGap(roomsOf(order[i]), roomsOf(order[j]), house.map_overlap),
        range(i + 1, order.length),
      )),
    }),
    { [order[order.length - 1]]: top },
    range(0, order.length - 1).reverse(),
  )
  const oyOf = f => oys[f]
  // Frame of the drawing: all room corners, plus the floor names on the left.
  const corners = map(([u, v]) => P(u, v, 0), chain(r => r.poly, rooms))
  const [labelX] = P(0, d, 0)
  const x0 = Math.floor(min(reduce(min, Infinity, map(c => c[0], corners)), labelX - 12) - FLOOR_LABEL - PAD)
  const width = max(MIN_WIDTH, Math.ceil(reduce(max, -Infinity, map(c => c[0], corners)) + PAD - x0))
  const right = x0 + width - PAD
  const height = Math.ceil(oyOf(order[0]) + reduce(max, 0, map(c => c[1], corners)) + SLAB + PAD)

  const floorGroup = f => {
    const oy = oyOf(f)
    const hereOf = r => marks.find(m => m.position && m.floor === f && m.room === r.name)
    const rs = filter(r => r.floor === f, rooms)
    const shapes = map(r => {
      const m = hereOf(r)
      const cls = m ? `here${sfx(m.tone)}` : r.kind === 'outside' ? 'out' : scannerRooms.includes(r.name) ? 'teal' : 'gray'
      return `<polygon class="${cls}" points="${pointsOf(map(([u, v]) => P(u, v, oy), r.poly))}" stroke-width="${m ? 2.5 : 0.5}"/>`
    }, rs).join('')
    const labels = map(r => {
      const [x, y] = P(...labelPoint(r), oy)
      return `<text class="${hereOf(r) ? 'ts on' : 'ts'}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="central">${esc(r.label ?? r.name)}</text>`
    }, filter(r => r.label !== false, rs)).join('')
    const dots = map(s => {
      const [x, y] = P(s.x, s.y, oy)
      return `<circle class="dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" stroke-width="1.2"/>`
    }, filter(s => s.floor === f && s.x != null, scanners)).join('')
    const [lx, ly] = P(0, d, oy)
    const name = `<text class="th" x="${(lx - 12).toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="end" dominant-baseline="central">${esc(f)}</text>`
    // The particle cloud (mark.cloud: [{ floor, x, y }]) as small dots.
    const clouds = map(m => map(p => {
      const [x, y] = P(p.x, p.y, oy)
      return `<circle class="${toned('pt', m.tone)}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.6"/>`
    }, filter(p => p.floor === f, m.cloud ?? [])).join(''), marks).join('')
    // The beacon lies flat on its own floor, inside that floor's group, so
    // the floors above cover it the same way they cover the rooms.
    const pins = map(m => (m.position && m.floor === f
      ? flatCircle(toned('halo', m.tone), m.position, 0.75, oy)
        + flatCircle(toned('pin', m.tone), m.position, 0.28, oy, ' stroke-width="2"')
      : ''), marks).join('')
    return `<g>${footprint ? slab(footprint, oy) : ''}${shapes}${labels}${dots}${clouds}${pins}${name}</g>`
  }

  const keyLines = mapIndexed((k, i) => {
    const y = 30 + LINE * (i + 1)
    return `<circle class="k${k.tone}" cx="${right - 6}" cy="${y - 5}" r="6"/>`
      + `<text class="tk" x="${right - 20}" y="${y}" text-anchor="end">${esc(k.name)}: ${esc(k.text)}</text>`
  }, key).join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x0} 0 ${width} ${height}">`
    + `${styleOf(theme, colours)}<rect class="bg" x="${x0}" width="${width}" height="${height}" rx="16"/>`
    + `<text class="tb" x="${right}" y="30" text-anchor="end">${caption}</text>${keyLines}`
    + `${map(floorGroup, order).join('')}</svg>`
}

// house: { floors, rooms, scannerRooms, footprint }, scanners, est (or null).
// tone: the device's place in the list; colours: the shades of every device
// (colours.js), so a device has the same colour here as on the map of all.
export const renderMap = (house, scanners, est, { theme, tone = 0, colours = DEFAULT_COLOURS } = {}) => draw(
  house, scanners, est ? [{ ...est, tone }] : [],
  est
    ? `${esc(est.room ?? 'unknown')} · ${esc(est.floor)}${est.updated ? ` · ${esc(est.updated)}` : ''}`
    : 'Not heard by any scanner',
  [], theme, colours,
)

// All devices on one map. ests: [{ name, tone, est (or null) }], updated: string.
export const renderMapAll = (house, scanners, ests, updated, { theme, colours = DEFAULT_COLOURS } = {}) => draw(
  house, scanners,
  map(e => ({ ...e.est, tone: e.tone }), filter(e => e.est, ests)),
  esc(updated ? `All devices · ${updated}` : 'All devices'),
  map(e => ({
    name: e.name, tone: e.tone, text: e.est ? `${e.est.room ?? 'unknown'} · ${e.est.floor}` : 'not heard',
  }), ests),
  theme, colours,
)

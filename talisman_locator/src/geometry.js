// 2D helpers for room polygons. A polygon is [[x, y], ...]. All pure.
import { addIndex, find, map, minBy, reduce } from 'ramda'

const mapIndexed = addIndex(map)

export const inside = ([x, y], poly) => addIndex(reduce)((acc, [x1, y1], i) => {
  const [x2, y2] = poly[(i + 1) % poly.length]
  return (y1 > y) !== (y2 > y) && x < x1 + ((y - y1) * (x2 - x1)) / (y2 - y1) ? !acc : acc
}, false, poly)

export const nearestOnSegment = ([px, py], [ax, ay], [bx, by]) => {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
  return [ax + t * dx, ay + t * dy]
}

const dist = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by)

export const nearestOnPolygon = (p, poly) => reduce(
  minBy(q => dist(p, q)),
  poly[0],
  mapIndexed((a, i) => nearestOnSegment(p, a, poly[(i + 1) % poly.length]), poly),
)

// rooms: [{ name, floor, poly, outside? }]
export const roomAt = (rooms, floor, p) =>
  find(r => r.floor === floor && inside(p, r.poly), rooms) ?? null

// Put a point that falls outside every room of its floor on the nearest room
// edge, pulled 5 cm inside. Returns { room, point, snapped }.
export const snapToRoom = (rooms, floor, p) => {
  const hit = roomAt(rooms, floor, p)
  if (hit) return { room: hit.name, point: p, snapped: false }
  const candidates = map(r => ({ r, q: nearestOnPolygon(p, r.poly) }), rooms.filter(r => r.floor === floor))
  if (candidates.length === 0) return { room: null, point: p, snapped: false }
  const { r, q } = reduce(minBy(({ q: c }) => dist(p, c)), candidates[0], candidates)
  const [cx, cy] = reduce(([sx, sy], [x, y]) => [sx + x / r.poly.length, sy + y / r.poly.length], [0, 0], r.poly)
  const d = dist(q, [cx, cy])
  const nudged = d === 0 ? q : [q[0] + ((cx - q[0]) * 0.05) / d, q[1] + ((cy - q[1]) * 0.05) / d]
  return { room: r.name, point: nudged, snapped: true }
}

// Room bias. A room may claim a strip of a neighbour: { claim: { Hall: 0.6 } }
// on the Living room means a point in the Hall that is at most 0.6 m from the
// Living room counts as the Living room. Use it where the solver often stops just short of a
// wall. Returns the claiming room's name, or `room` when nothing claims it.
export const claimedRoom = (rooms, floor, p, room) => {
  const claims = rooms.filter(r => r.floor === floor && r.name !== room && r.claim?.[room] != null)
  const hit = find(r => dist(p, nearestOnPolygon(p, r.poly)) <= r.claim[room], claims)
  return hit ? hit.name : room
}

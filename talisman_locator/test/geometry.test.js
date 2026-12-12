import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claimedRoom, inside, nearestOnSegment, snapToRoom } from '../src/geometry.js'

const square = [[0, 0], [2, 0], [2, 2], [0, 2]]
const rooms = [
  { name: 'A', floor: '1F', poly: square },
  { name: 'B', floor: '1F', poly: [[2, 0], [4, 0], [4, 2], [2, 2]] },
  { name: 'C', floor: '2F', poly: square },
]

test('inside works for a square', () => {
  assert.equal(inside([1, 1], square), true)
  assert.equal(inside([3, 1], square), false)
})

test('nearestOnSegment clamps to the ends', () => {
  assert.deepEqual(nearestOnSegment([5, 0], [0, 0], [2, 0]), [2, 0])
  assert.deepEqual(nearestOnSegment([1, 3], [0, 0], [2, 0]), [1, 0])
})

test('snapToRoom keeps a point that is inside a room', () => {
  assert.deepEqual(snapToRoom(rooms, '1F', [3, 1]), { room: 'B', point: [3, 1], snapped: false })
})

test('snapToRoom moves an outside point into the nearest room on its floor', () => {
  const r = snapToRoom(rooms, '1F', [3.5, -1])
  assert.equal(r.room, 'B')
  assert.equal(r.snapped, true)
  assert.equal(inside(r.point, rooms[1].poly), true)
})

test('snapToRoom only uses rooms on the same floor', () => {
  assert.equal(snapToRoom(rooms, '2F', [3, 1]).room, 'C')
})

test('claimedRoom gives a strip of the neighbour to the claiming room', () => {
  const rs = [{ ...rooms[0] }, { ...rooms[1], claim: { A: 0.5 } }, rooms[2]]
  assert.equal(claimedRoom(rs, '1F', [1.6, 1], 'A'), 'B')
  assert.equal(claimedRoom(rs, '1F', [1.4, 1], 'A'), 'A')
  assert.equal(claimedRoom(rs, '1F', [3, 1], 'B'), 'B')
  assert.equal(claimedRoom(rs, '2F', [1.9, 1], 'C'), 'C')
})

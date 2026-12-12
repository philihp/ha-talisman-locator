import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reduce } from 'ramda'
import { addSample, median, medians, parseState, prune, updateLatest, withHeld } from '../src/window.js'

test('median of odd and even lists, and empty', () => {
  assert.equal(median([3, 1, 2]), 2)
  assert.equal(median([4, 1, 3, 2]), 2.5)
  assert.equal(median([]), null)
})

test('parseState turns HA strings into numbers or null', () => {
  assert.equal(parseState('12.589'), 12.589)
  assert.equal(parseState('unknown'), null)
  assert.equal(parseState('unavailable'), null)
})

test('prune drops samples older than the window', () => {
  const w = [{ key: 'a', value: 1, t: 0 }, { key: 'a', value: 2, t: 50_000 }]
  assert.deepEqual(prune(70_000, 60)(w), [{ key: 'a', value: 2, t: 50_000 }])
})

test('medians per key skip null values', () => {
  const w = reduce((acc, s) => addSample(s)(acc), [], [
    { key: 'a', value: 1, t: 1 }, { key: 'a', value: 9, t: 2 }, { key: 'a', value: 2, t: 3 },
    { key: 'b', value: null, t: 4 }, { key: 'b', value: 5, t: 5 },
  ])
  assert.deepEqual(medians(w), { a: 2, b: 5 })
})

test('withHeld fills scanners missing from the window, but not lost ones', () => {
  const latest = reduce((l, s) => updateLatest(s)(l), {}, [
    { key: 'a', value: 3, t: 1000 }, { key: 'b', value: 7, t: 1000 }, { key: 'c', value: 4, t: 1000 }, { key: 'c', value: null, t: 2000 },
  ])
  assert.deepEqual(withHeld(latest, 5000)({ a: 2 }), { a: 2, b: 7 })
})

test('withHeld drops held values older than holdSeconds', () => {
  const latest = updateLatest({ key: 'b', value: 7, t: 0 })({})
  assert.deepEqual(withHeld(latest, 599_000, 600)({}), { b: 7 })
  assert.deepEqual(withHeld(latest, 601_000, 600)({}), {})
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { colourOf, PALETTE, shadesOf } from '../src/colours.js'

test('colourOf takes a palette name, a #rrggbb, or the colour of the place', () => {
  assert.equal(colourOf('Green', 0), PALETTE.green)
  assert.equal(colourOf(undefined, 1), PALETTE.blue)
  assert.equal(colourOf('not-a-colour', 2), PALETTE.purple)
  assert.equal(colourOf('#ff0000', 0).pin, '#FF0000')
  assert.equal(colourOf('00ff00', 0).pin, '#00FF00')
})

test('shadesOf mixes darker and lighter shades from one colour', () => {
  const s = shadesOf('#808080')
  assert.equal(s.pin, '#808080')
  assert.equal(s.room, '#D9D9D9')
  assert.equal(s.cloud, '#535353')
  assert.equal(s.darkRoom, '#3A3A3A')
  assert.equal(s.darkCloud, '#ACACAC')
})

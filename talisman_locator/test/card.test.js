import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CARD_FILE, installCard } from '../src/card.js'

const source = fileURLToPath(new URL(`../www/${CARD_FILE}`, import.meta.url))

test('installCard writes the card once and again only when it changed', () => {
  const www = mkdtempSync(join(tmpdir(), 'www-'))
  const target = join(www, 'talisman-locator', CARD_FILE)
  assert.equal(installCard(source, www), true)
  assert.equal(readFileSync(target, 'utf8'), readFileSync(source, 'utf8'))
  assert.equal(installCard(source, www), false)
  writeFileSync(target, 'old')
  assert.equal(installCard(source, www), true)
})

test('the card defines talisman-map-card and sets data-theme', () => {
  const js = readFileSync(source, 'utf8')
  assert.ok(js.includes("customElements.define('talisman-map-card'"))
  assert.ok(js.includes("setAttribute('data-theme', theme)"))
})

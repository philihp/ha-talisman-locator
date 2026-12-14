// The map card (www/talisman-map-card.js) goes into the www folder of the
// Home Assistant config, where Home Assistant serves it as
// /local/talisman-locator/talisman-map-card.js.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const CARD_FILE = 'talisman-map-card.js'
export const CARD_URL = `/local/talisman-locator/${CARD_FILE}`

// Writes the card into wwwDir/talisman-locator when it is missing or
// different. Returns true when it wrote the file.
export const installCard = (source, wwwDir) => {
  const dir = join(wwwDir, 'talisman-locator')
  const target = join(dir, CARD_FILE)
  const content = readFileSync(source, 'utf8')
  if (existsSync(target) && readFileSync(target, 'utf8') === content) return false
  mkdirSync(dir, { recursive: true })
  writeFileSync(target, content)
  return true
}

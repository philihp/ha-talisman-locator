import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('the Dockerfile copies nothing that .dockerignore leaves out', () => {
  const ignored = new Set(read('.dockerignore').split('\n').map(l => l.trim()).filter(Boolean))
  const copied = read('Dockerfile').split('\n')
    .filter(l => l.startsWith('COPY '))
    .flatMap(l => l.split(/\s+/).slice(1, -1))
  assert.deepEqual(copied.filter(c => ignored.has(c)), [])
})

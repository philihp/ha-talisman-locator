// Backfill: run the particle filter over past distance readings, so that
// the filter starts warm after a start or a reconnect, not from particles
// spread over the whole house. All functions are pure.
import {
  chain, isNil, map, range, reduce, reject, sortBy, prop, toPairs,
} from 'ramda'
import { medians, parseState, prune, updateLatest, withHeld } from './window.js'
import { buildReadings, keyOfEntity } from './locate.js'
import { step, summary } from './particle.js'

// Result of the Home Assistant websocket command
// history/history_during_period with minimal_response and no_attributes:
// { entity_id: [{ s: state, lu: seconds, lc?: seconds }, ...] }
// -> samples [{ key, value, t }] sorted by t (milliseconds).
export const historySamples = result => sortBy(prop('t'), reject(
  ({ t }) => !Number.isFinite(t),
  chain(([entityId, states]) => map(e => ({
    key: keyOfEntity(entityId),
    value: parseState(e.s),
    t: 1000 * (e.lu ?? e.lc),
  }), states ?? []), toPairs(result ?? {})),
))

// The first index at or after `from` whose sample is later than `now`.
const nextIndex = (samples, from, now) => {
  const go = (lo, hi) => {
    if (lo >= hi) return lo
    const mid = (lo + hi) >> 1
    return samples[mid].t > now ? go(lo, mid) : go(mid + 1, hi)
  }
  return go(from, samples.length)
}

// Replay the ticks from `start` to `end` (milliseconds), one every
// intervalSeconds, the same way the add-on does them live.
// Returns { cloud, window, latest, path }: the filter state, the median
// window and the latest values at `end`, and the summary at each tick.
export const replay = ({ config, opts, windowSeconds, intervalSeconds }) => (samples, start, end, cloud) => {
  const ms = intervalSeconds * 1000
  const ticks = map(i => start + i * ms, range(0, Math.max(0, Math.floor((end - start) / ms)) + 1))
  const tick = (acc, now) => {
    const j = nextIndex(samples, acc.i, now)
    const fresh = samples.slice(acc.i, j)
    const window = prune(now, windowSeconds)([...acc.window, ...fresh])
    const latest = reduce((l, s) => updateLatest(s)(l), acc.latest, fresh)
    const meds = withHeld(latest, now, windowSeconds * 10)(medians(window))
    const dt = isNil(acc.last) ? intervalSeconds : (now - acc.last) / 1000
    const next = step(config, opts)(dt, buildReadings(config)(meds))(acc.cloud)
    const s = summary(config.floors, opts)(next)
    return {
      cloud: next, window, latest, i: j, last: now,
      path: [...acc.path, { t: now, floor: s.floor, x: s.position[0], y: s.position[1], spread: s.spread }],
    }
  }
  const out = reduce(tick, { cloud, window: [], latest: {}, i: 0, last: null, path: [] }, ticks)
  return { cloud: out.cloud, window: out.window, latest: out.latest, path: out.path }
}

// Join the window from a backfill with the samples that came live while
// the history was loading. A sample that is in both is kept once.
export const joinWindows = (a, b) => sortBy(prop('t'), [
  ...a,
  ...reject(s => a.some(x => x.key === s.key && x.t === s.t), b),
])

// The newer value per scanner.
export const joinLatest = (a, b) => reduce(
  (acc, [key, v]) => (acc[key] && acc[key].t >= v.t ? acc : { ...acc, [key]: v }),
  a,
  toPairs(b),
)

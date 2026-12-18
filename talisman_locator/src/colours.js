// Device colours for the maps. Each device has a set of shades: the pin,
// the particle cloud, the fill and outline of its room, in light and dark
// mode. A device in devices.yaml can name a colour of the palette or give
// any #rrggbb, from which the shades are mixed. Pure.
import { map, pipe, splitEvery } from 'ramda'

const hexOf = n => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')
const rgbOf = pipe(s => s.replace('#', ''), splitEvery(2), map(h => parseInt(h, 16)))
const toHex = rgb => `#${rgb.map(hexOf).join('')}`.toUpperCase()
// mix(c, towards, t): t = 0 is c, t = 1 is towards.
const mix = towards => t => c => toHex(rgbOf(c).map((v, i) => v + (rgbOf(towards)[i] - v) * t))
const darker = mix('#000000')
const lighter = mix('#ffffff')

// pin: the dot, the halo and the key. cloud: the particles. room / edge:
// the room the device is in. The dark set only changes cloud, room and edge.
export const PALETTE = {
  orange: { pin: '#D85A30', cloud: '#993C1D', room: '#F5C4B3', edge: '#993C1D', darkCloud: '#F0997B', darkRoom: '#712B13', darkEdge: '#F0997B' },
  blue: { pin: '#185FA5', cloud: '#0C447C', room: '#B5D4F4', edge: '#0C447C', darkCloud: '#85B7EB', darkRoom: '#0C447C', darkEdge: '#85B7EB' },
  purple: { pin: '#7F3FBF', cloud: '#4B1F7A', room: '#D9C3F0', edge: '#4B1F7A', darkCloud: '#C9A6EC', darkRoom: '#4B1F7A', darkEdge: '#C9A6EC' },
  green: { pin: '#639922', cloud: '#3B6D11', room: '#C0DD97', edge: '#3B6D11', darkCloud: '#97C459', darkRoom: '#27500A', darkEdge: '#97C459' },
  pink: { pin: '#D4537E', cloud: '#993556', room: '#F4C0D1', edge: '#993556', darkCloud: '#ED93B1', darkRoom: '#72243E', darkEdge: '#ED93B1' },
}
// The order that devices without a colour take, by their place in the list.
export const ORDER = ['orange', 'blue', 'purple', 'green', 'pink']

// The shades of any #rrggbb.
export const shadesOf = hex => {
  const pin = toHex(rgbOf(hex))
  return {
    pin,
    cloud: darker(0.35)(pin),
    room: lighter(0.7)(pin),
    edge: darker(0.35)(pin),
    darkCloud: lighter(0.35)(pin),
    darkRoom: darker(0.55)(pin),
    darkEdge: lighter(0.35)(pin),
  }
}

const HEX = /^#?[0-9a-fA-F]{6}$/

// The shades for a device: its named or #rrggbb colour, or else the colour
// of its place in the list. An unknown name falls back to the place.
export const colourOf = (colour, index) => {
  const name = typeof colour === 'string' ? colour.trim().toLowerCase() : ''
  if (PALETTE[name]) return PALETTE[name]
  if (HEX.test(name)) return shadesOf(name.startsWith('#') ? name : `#${name}`)
  return PALETTE[ORDER[index % ORDER.length]]
}

// The default colours, for maps drawn without a device list.
export const DEFAULT_COLOURS = map(n => PALETTE[n], ORDER)

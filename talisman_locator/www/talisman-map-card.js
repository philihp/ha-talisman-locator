// Talisman map card: shows a Talisman Locator map image entity in the page.
//
//   type: custom:talisman-map-card
//   entity: image.talisman_locator_map_of_all_devices
//
// A picture card shows the map as an <img>, and an <img> does not always see
// the dark mode of the Home Assistant app: after a refresh the map can come
// back light. This card fetches the SVG, puts it in the page, and sets
// data-theme on it from the dark mode of Home Assistant, so every new map
// has the same colours as the dashboard. The old map stays in place until
// the new one is ready, so a new map does not flicker.
// Works with the add-on option map_theme: auto (the default).

const themeOf = hass => (hass?.themes?.darkMode ? 'dark' : 'light')

const pictureOf = (hass, entity) => hass?.states?.[entity]?.attributes?.entity_picture

// The add-on draws the SVG, but treat it as data: no scripts, no handlers.
const cleaned = svg => {
  svg.querySelectorAll('script, foreignObject').forEach(n => n.remove())
  ;[svg, ...svg.querySelectorAll('*')].forEach(el =>
    [...el.attributes]
      .filter(a => /^on/i.test(a.name) || /^\s*javascript:/i.test(a.value))
      .forEach(a => el.removeAttribute(a.name)))
  return svg
}

const parsed = text => {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const svg = doc.documentElement
  return svg?.nodeName === 'svg' && !doc.querySelector('parsererror') ? cleaned(svg) : null
}

const sized = svg => {
  svg.removeAttribute('width')
  svg.removeAttribute('height')
  svg.setAttribute('style', 'display:block;width:100%;height:auto')
  return svg
}

class TalismanMapCard extends HTMLElement {
  setConfig(config) {
    if (!config?.entity) throw new Error('Set entity: the image entity of a Talisman Locator map')
    this._config = config
    this._shown = null
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' }).innerHTML = '<ha-card><div class="map"></div></ha-card>'
        + '<style>ha-card{overflow:hidden}.map{line-height:0}.msg{line-height:normal;padding:16px}</style>'
    }
    this._load()
  }

  set hass(hass) {
    this._hass = hass
    this._load()
  }

  // Loads the map again when the picture or the dark mode changes. Only the
  // newest request may put its map in the page.
  _load() {
    const url = pictureOf(this._hass, this._config?.entity)
    const theme = themeOf(this._hass)
    const key = `${url}|${theme}`
    if (!this.shadowRoot) return
    if (!url) {
      this._show(null, `${this._config?.entity ?? 'The entity'} is not available`)
      return
    }
    if (key === this._shown || key === this._wanted) return
    // After a failed load, wait 10 s before trying the same map again.
    if (key === this._failed?.key && Date.now() - this._failed.at < 10_000) return
    this._wanted = key
    fetch(url, { credentials: 'same-origin' })
      .then(r => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(text => {
        if (this._wanted !== key) return
        const svg = parsed(text)
        if (!svg) throw new Error('not an SVG map')
        svg.setAttribute('data-theme', theme)
        this._show(sized(svg))
        this._shown = key
      })
      .catch(e => {
        if (this._wanted === key) this._wanted = null
        this._failed = { key, at: Date.now() }
        // Keep the last good map; show the error only when there is none.
        if (!this._shown) this._show(null, `Could not load the map: ${e.message}`)
      })
  }

  _show(svg, message) {
    const box = this.shadowRoot.querySelector('.map')
    if (svg) {
      box.replaceChildren(svg)
      return
    }
    const p = document.createElement('div')
    p.className = 'msg'
    p.textContent = message
    box.replaceChildren(p)
  }

  getCardSize() {
    return 8
  }

  static getStubConfig(hass) {
    const entity = Object.keys(hass?.states ?? {}).find(id => /^image\.talisman_locator_.*map/.test(id))
    return { entity: entity ?? 'image.talisman_locator_map_of_all_devices' }
  }
}

if (!customElements.get('talisman-map-card')) customElements.define('talisman-map-card', TalismanMapCard)

window.customCards = window.customCards ?? []
if (!window.customCards.some(c => c.type === 'talisman-map-card')) {
  window.customCards.push({
    type: 'talisman-map-card',
    name: 'Talisman map',
    description: 'A Talisman Locator map in the colours of the dashboard',
  })
}

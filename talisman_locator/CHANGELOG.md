# Changelog

## 0.9.0

- A survey spot lists the devices that were at it: `with: [talisman, ...]`.
  When the window is over, the add-on records only those devices. Before,
  it recorded every device in `devices.yaml`, so a device that was
  somewhere else (a dog's collar, say) got readings for the wrong place.
- A device that is not in a spot's `with` has no readings at that spot,
  for the calibration and for the fingerprints.
- A spot with a window and no `with` keeps the readings that it already
  has, but the add-on records no new device for it. Add `with` to record
  a device that you add later.

## 0.8.0

- The device list is now `devices.yaml` in the house folder, not an
  add-on option. The add-on reads it again when it changes: a new device
  needs no restart and no release. On the first start, the add-on writes
  the file from the `beacons` option. A removed device loses its entities.
- A device in `devices.yaml` can set `colour`: a palette name or any
  `#rrggbb`.
- Five device colours, by the order of the devices: orange, blue, purple,
  green, pink. Before, there were three, and a fourth device took orange
  again.
- A device's own map now draws the device in its own colour, the same as
  on the map of all devices. Before, every device's own map was orange.

## 0.7.0

- New map card, `custom:talisman-map-card`. It shows a map image entity
  in the page with the dark mode of Home Assistant, so the map keeps the
  colours of the dashboard after each new map and after a refresh. It
  keeps the old map until the new one is ready, so it does not flicker.
  The add-on copies the card to `www/talisman-locator/`; add it as a
  dashboard resource (see the documentation).
- With `map_theme: auto`, `data-theme="dark"` or `"light"` on the map's
  `<svg>` now wins over the dark mode of the device.
- `map_min_move` now defaults to 0: the map is drawn again at each new
  estimate. An installed add-on keeps the value in its options; set it to
  0 there to get the new behaviour.

## 0.6.2

- Less flicker: the map is drawn again only when a device changes room or
  floor, moves `map_min_move` metres (new option, default 1) from where
  the last map showed it, or after 5 minutes. Before, a move of 0.25 m
  was enough, so the map changed almost every tick and the dashboard
  loaded the image again each time.

## 0.6.1

- The floors on the map overlap again, so the map is shorter. A floor
  covers a strip along the back edges of the floor below it, 0.9 m
  (3 ft) deep by default. Set `map_overlap` (metres) in `rooms.yaml` to
  change it. A floor never covers a room name of a floor below it.
- New option `map_theme` (`auto`, `light`, `dark`). `auto` follows the
  dark mode of the device. The Home Assistant app does not always pass
  its dark mode to the image, so set `light` or `dark` to fix the colours.

## 0.6.0

- The shipped seed is now a fictional example house. The repository no
  longer holds a real house: the rooms, scanners and spots of your house
  stay only in `talisman_locator/` in your Home Assistant configuration
  folder. An install with these files sees no change.
- The tests use the example house. `tools/example.js` makes its spot
  readings from the geometry.
- New room key `label`: a short name for the map. It replaces a list of
  short names in the code.
- `npm run fit` without a folder reports on the example house. It no
  longer writes files.

## 0.5.1

- New `map_rotation` in `rooms.yaml` (0, 90, 180, 270): turns the house
  around on the map, so it shows the house from another corner.
- The map frame is cut to the drawing (about 535 px wide, was 680) and the
  text is larger, so the map stays readable at phone width.
- The floors on the map are stacked with the smallest gap at which no
  floor covers the floor below: the shapes touch but do not overlap. The
  gap is computed from the room shapes, so it follows `map_rotation`.
- Test fix: the end-to-end test waits for the filter to settle after the
  backfill instead of reading the first tick.

## 0.5.0

- Several devices: the new option `beacons` lists the devices to locate
  (for example the Talisman, a watch and a phone through Private BLE
  Device). Each device gets its own entities, map and particle filter.
  The older option `beacon` still works.
- Calibration for each device: a device gets the calibration of the
  reference device, plus its own level and per-scanner offsets, fitted
  from its recorded spots. The fingerprints are per device.
- Survey spots: a spot in `spots.yaml` can give a time window instead of
  readings. The add-on takes each device's readings from the history and
  keeps them in `recorded.json`.
- New "Map of all devices" image entity, with one colour for each device.
- Every entity is now also unavailable when the add-on stops
  (`talisman_locator/availability`).

## 0.4.0

- New particle filter for the position. It replaces the floor, position
  and room of the solver. It allows a fast walk between two readings, and
  it recovers when it is lost. Option `position_filter: none` goes back to
  the solver only.
- New options `particles` (500) and `walk_speed` (1.4 m/s).
- Backfill: at start and after a reconnect, the filter runs over the last
  `backfill_minutes` (30) of distances from the Home Assistant history,
  so it starts warm at the real position.
- New Spread sensor and `spread` and `floor_share` attributes: how sure
  the filter is.
- The map shows a sample of the particles.
- On 10 recorded spots (2 minutes of ticks with the default options),
  the mean error goes from 1.17 m (solver) to 0.90 m (particle filter).
  The floor is correct on all 10.

## 0.3.1

- Fix: the 0.3.0 image did not build. `.dockerignore` left out the
  folder with the seed spots, which the Dockerfile now copies.

## 0.3.0

- The house files move to `talisman_locator/` in the Home Assistant
  configuration folder, as YAML: `rooms.yaml`, `scanners.yaml` and
  `spots.yaml`. They are the only source for the house. A new release
  never changes them, so a new spot or a room change needs no release.
- The add-on fits the distance calibration and the fingerprints from
  `spots.yaml` itself, at start and when the file changes.
- The add-on reads the house files again when one changes, without a
  restart. A file that does not parse keeps the last good version.
- On the first start, the rooms, scanners and recorded spots from the old
  configuration folder are carried over.
- New option `house_dir`. The add-on now maps the Home Assistant
  configuration folder (`homeassistant_config:rw`).

## 0.2.5

- Recorded spots now keep their position (`at` in `fingerprints.json`).
  When the live readings match a spot, the published position moves
  toward that spot: fully at a perfect match, not at all at
  `fingerprint_threshold`. A new `position_source` attribute says
  `solver`, `blend` or `fingerprint`. This fixes places where one
  scanner reads much closer than it is, so trilateration alone is wrong.
- New recorded spot where one switch reads about 1.7 m instead of the
  true 3.0 m. The other labelled spots confirm that the switch position
  is correct, so this spot is a fingerprint only.
- Shipped spots now also fill missing keys (such as `at`) in a spot of
  the same name in the config folder copy.

## 0.2.4

- Room bias: a room in `rooms.json` can claim a strip of a neighbour with
  `claim: { <neighbour>: <metres> }`, for a wall where the solver often
  stops just short.
- New recorded spot. It is a fingerprint
  only (`calibrate: false` in `calibration/spots.json`), so the distance
  calibration does not change.
- Shipped fingerprints that the config folder copy lacks are now added
  to it at start, so new spots reach an existing install.

## 0.2.3

- The beacon marker lies flat on its own floor: it is an ellipse in the
  floor plane at the solved x, y, drawn in that floor's layer, so the
  floors above cover it like they cover the rooms.
- The room that the published room sensor names (the room whose lights
  the button toggles) has a thick outline and a bold label.

## 0.2.2

- The map follows dark mode: every colour is a CSS class with a
  `prefers-color-scheme: dark` palette.

## 0.2.1

- Fix: after a Home Assistant restart the add-on stopped reconnecting
  (an error without a close event ended the retry loop) and kept
  publishing its last position. It now retries after any error or close,
  and a watchdog reconnects when HA is silent for 2 minutes.
- While HA is not connected, the entities show as unavailable instead of
  a stale room.
- A held distance (repeated value with no new event) is used for at most
  10 times the window. Readings from before a reconnect are dropped.

## 0.2.0

- New `image.talisman_locator_map` entity: an isometric map of the house
  with the beacon marked and its room highlighted. It is redrawn when the
  room or position changes, and at least every 5 minutes.
- `rooms.json` has a `footprint` and per-room `labelAt`. An older copy in
  the configuration folder gets these keys from the defaults.

## 0.1.1

- Run node as the container entry point, not under s6. The Supervisor
  token did not reach the process, and the MQTT service request failed
  with 403.
- Show the Supervisor error body in the log.

## 0.1.0

- First version: median window, per-scanner calibration, floor-first
  trilateration, room snap, fingerprint match, MQTT discovery.

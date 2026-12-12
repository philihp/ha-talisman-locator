# Changelog

## 0.2.4

- Room bias: a room in `rooms.json` can claim a strip of a neighbour with
  `claim: { <neighbour>: <metres> }`. The Den claims 0.6 m of the Basement,
  because the solver often stops just short of that wall when the beacon
  is in the Den.
- New recorded spot: the middle of the Den couch. It is a fingerprint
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

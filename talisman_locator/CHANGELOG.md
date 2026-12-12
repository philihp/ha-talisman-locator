# Changelog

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

# Talisman Locator

This add-on finds a BLE beacon in the house. It reads the Bermuda
distance sensors (`sensor.<beacon>_distance_to_<scanner>`), calculates
the room, the floor and a 3D position, and publishes them to MQTT.
Home Assistant discovers the result as one device with these sensors:

| Sensor | Value |
|---|---|
| Room | Room name. The attributes show the solver room, the fingerprint match and the source of the room. |
| Floor | `1F`, `2F` or `3F` |
| X, Y, Z | Position in metres. X is from the front (east) wall to the rear. Y is from the south wall to the north. Z is height above the 1F floor. |
| Fit error | RMS residual of the solver, in metres (diagnostic) |
| Scanners heard | Number of scanners in the calculation (diagnostic) |
| Map (image) | Isometric map of the house. The room of the beacon is highlighted and the beacon is a dot. Show it with a Picture entity card. |

## Requirements

- Bermuda, with the distance sensors of the beacon enabled.
- The Mosquitto broker add-on and the MQTT integration.

## How it works

1. It keeps the last `window_seconds` of distance values from each scanner and uses the median.
2. It corrects each distance with `calibration.json`: `true = a * reported^b * exp(offset[scanner])`.
3. It selects the floor of the nearest scanner.
4. It solves the position with weighted Levenberg-Marquardt inside that floor.
5. If the position is outside all rooms, it moves the position into the nearest room.
   A room can claim a strip of a neighbour (`claim` in `rooms.json`, see below).
6. It compares the readings with the recorded spots in `fingerprints.json`. If the readings are a close match (less than `fingerprint_threshold`), the room of the recorded spot replaces the solver room. This helps in rooms with no scanners nearby. A close match also moves the published position toward the recorded spot (fully at a perfect match, not at all at the threshold). The `position_source` attribute shows `solver`, `blend` or `fingerprint`.

## Configuration

| Option | Default | Description |
|---|---|---|
| `beacon` | `talisman` | Beacon name in the Bermuda entity IDs. |
| `window_seconds` | `60` | Length of the median window. |
| `interval_seconds` | `10` | Time between two published estimates. |
| `fingerprint_threshold` | `1.2` | Maximum fingerprint distance that replaces the solver room. Two different recorded spots are always more than 2.0 apart. |

## House files

On the first start, the add-on writes these files to its configuration
folder (`/addon_configs/<id>_talisman_locator/`). You can edit them.
Restart the add-on after a change.

- `rooms.json`: room polygons and floor heights. A room can have
  `"claim": { "Basement": 0.6 }`. Then a position in the Basement that is
  0.6 m or less from this room counts as this room. Keys that your copy
  lacks come from the shipped file.
- `scanners.json`: scanner positions.
- `calibration.json`: distance calibration.
- `fingerprints.json`: recorded spots. Shipped spots that your copy
  lacks are added at start. Your spot wins when both have the same name.

To recalibrate, add labelled spots to `calibration/spots.json` in the
repository and run `npm run fit`. A spot with `"calibrate": false` is a
fingerprint only and is not in the distance fit. Then copy the new `calibration.json`
and `fingerprints.json` to the configuration folder.

## Limits

- The front (street side) of 2F and 3F has no scanners. The solver
  cannot put the beacon there. Only a fingerprint match can name those
  rooms. Add scanners there to fix this.
- The shipped calibration comes from 9 labelled spots, plus 2
  fingerprint-only spots. Leave-one-out test (solver only): room
  correct 10 of 11, floor correct 11 of 11, median error 1.8 m.

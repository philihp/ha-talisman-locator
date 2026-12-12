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
2. It corrects each distance with a calibration that it fits from `spots.yaml`: `true = a * reported^b * exp(offset[scanner])`.
3. It selects the floor of the nearest scanner.
4. It solves the position with weighted Levenberg-Marquardt inside that floor.
5. If the position is outside all rooms, it moves the position into the nearest room.
   A room can claim a strip of a neighbour (`claim` in `rooms.yaml`, see below).
6. It compares the readings with the recorded spots in `spots.yaml`. If the readings are a close match (less than `fingerprint_threshold`), the room of the recorded spot replaces the solver room. This helps in rooms with no scanners nearby. A close match also moves the published position toward the recorded spot (fully at a perfect match, not at all at the threshold). The `position_source` attribute shows `solver`, `blend` or `fingerprint`.

## Configuration

| Option | Default | Description |
|---|---|---|
| `beacon` | `talisman` | Beacon name in the Bermuda entity IDs. |
| `window_seconds` | `60` | Length of the median window. |
| `interval_seconds` | `10` | Time between two published estimates. |
| `fingerprint_threshold` | `1.2` | Maximum fingerprint distance that replaces the solver room. Two different recorded spots are always more than 2.0 apart. |
| `house_dir` | `/homeassistant/talisman_locator` | Folder of the house files, inside the add-on. `/homeassistant` is the Home Assistant configuration folder. |

## House files

The house files are in `talisman_locator/` in the Home Assistant
configuration folder (`/config/talisman_locator/`). You can edit them
with the File editor, Studio Code Server or Samba. The add-on reads them
again within one interval after a change. You do not have to restart it.
If a file does not parse, the add-on keeps the last good version and
writes the error to its log.

- `rooms.yaml`: floor heights and room polygons. A room can have
  `claim: { Basement: 0.6 }`. Then a position in the Basement that is
  0.6 m or less from this room counts as this room.
- `scanners.yaml`: scanner positions.
- `spots.yaml`: labelled spots. Each spot has a `name`, a `room`, its
  true position `truth: [x, y, z]` (z above the 1F floor) and the median
  Bermuda distance per scanner in `medians`. The add-on fits the distance
  calibration and the fingerprints from this file. A spot with
  `calibrate: false` is a fingerprint only and is not in the distance fit.

On the first start the add-on writes these files from the shipped seed.
It keeps the rooms, scanners and recorded spots of a version before
0.3.0 from its old configuration folder
(`/addon_configs/<id>_talisman_locator/`). After that, the files in
`talisman_locator/` are the only source. A new release never changes them.

To record a spot: put the beacon at a known place for 3 to 5 minutes,
take the median of each `sensor.<beacon>_distance_to_*` over that time,
and add a spot to `spots.yaml`. To see the leave-one-out test for your
files, run `npm run fit -- <folder>` in the repository.

## Limits

- The front (street side) of 2F and 3F has no scanners. The solver
  cannot put the beacon there. Only a fingerprint match can name those
  rooms. Add scanners there to fix this.
- The shipped calibration comes from 9 labelled spots, plus 2
  fingerprint-only spots. Leave-one-out test (solver only): room
  correct 10 of 11, floor correct 11 of 11, median error 1.8 m.

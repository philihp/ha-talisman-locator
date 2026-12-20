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
6. With `position_filter: particle` (the default), a particle filter replaces the floor, position and room of steps 3 to 5. See "Particle filter" below. The solver still gives the `rms` fit error.
7. It compares the readings with the recorded spots in `spots.yaml`. If the readings are a close match (less than `fingerprint_threshold`), the room of the recorded spot replaces the solver room. This helps in rooms with no scanners nearby. A close match also moves the published position toward the recorded spot (fully at a perfect match, not at all at the threshold). The `position_source` attribute shows `solver`, `blend` or `fingerprint`.

## Configuration

| Option | Default | Description |
|---|---|---|
| `beacons` | `talisman` | Used once: on the first start, the add-on writes `devices.yaml` in the house folder from this list. After that, `devices.yaml` is the device list. See "Several devices". |
| `beacon` | (none) | Older single-device option. If set, this device comes first. |
| `window_seconds` | `60` | Length of the median window. |
| `interval_seconds` | `10` | Time between two published estimates. |
| `fingerprint_threshold` | `1.2` | Maximum fingerprint distance that replaces the solver room. Two different recorded spots are always more than 2.0 apart. |
| `position_filter` | `particle` | `particle` uses the particle filter. `none` uses only the solver, as in 0.3. |
| `particles` | `500` | Number of particles. More particles give a smoother estimate and use more CPU. |
| `walk_speed` | `1.4` | Fast walking speed in m/s. It sets how far a particle can move between two ticks. |
| `backfill_minutes` | `30` | At start and after a reconnect to Home Assistant, the particle filter runs over this many minutes of past distances first. `0` turns the backfill off. |
| `house_dir` | `/homeassistant/talisman_locator` | Folder of the house files, inside the add-on. `/homeassistant` is the Home Assistant configuration folder. |

## Several devices

The add-on can locate beacons, phones and watches at the same time. Each
device needs per-scanner distance sensors in Bermuda (for a phone or a
watch, through the Private BLE Device integration). Bermuda creates the
"Distance to …" sensors disabled: enable them.

The device list is `devices.yaml` in the house folder, next to
`rooms.yaml`. The add-on reads it again when it changes, so a new device
needs no restart, no new option and no new release. On the first start of
0.8.0 the add-on writes this file from the `beacons` option; from then on
the file is the list. Example:

```yaml
devices:
  - beacon: talisman
    name: Talisman
  - beacon: my_apple_watch
    name: Watch
  - beacon: deuterium_ble
    name: Phone
  - beacon: isutro
    name: iSutro
    colour: green
```

- `beacon`: the device's name in its Bermuda entity IDs
  (`sensor.<beacon>_distance_to_<scanner>`).
- `name`: the name in Home Assistant (`sensor.<name>_locator_room`) and on
  the maps.
- `colour` (optional): `orange`, `blue`, `purple`, `green`, `pink`, or any
  `#rrggbb`. Without it, a device takes the colour of its place in the
  list, in that order, and the sixth device takes orange again. A device's
  own map uses the same colour as the map of all devices.

A device that you remove from the file loses its entities in Home
Assistant. Each device gets its own sensors, its own map and its own
particle filter. With more than one device, the add-on also publishes
"Map of all devices", with one colour for each device.

### Calibration for each device

Each device sends at its own power and is carried in its own way, so its
distances are off by its own factor. The add-on fits the calibration of
the device with the most labelled readings (the reference, at first the
Talisman). Every other device gets the reference calibration, plus:

- one level offset for the device, and
- a small offset for each scanner.

Both offsets shrink toward 0 when there are few readings. A device with no
recorded spots uses the reference calibration. Each recorded spot moves
it toward its own calibration. The fingerprints are also per device: a
device matches only its own recorded spots.

### Survey spots

A spot in `spots.yaml` can give a time window instead of readings:

```yaml
  - name: Living — couch
    room: Living
    truth: [7.5, 6, 0.6]
    window: ['2026-12-14T10:00:00Z', '2026-12-14T10:01:00Z']
    with: [talisman, philihp_s_apple_watch]
```

`with` lists the devices (by `beacon`) that were at `truth` for the
whole window. When the window is over, the add-on takes the readings of
those devices only from the Home Assistant history. It records no other
device, so each device has its own surveys: a device that was somewhere
else does not get readings for this spot. A spot without `with` keeps
the readings that it already has, but the add-on records no new device
for it. It keeps them in `recorded.json` next to
`spots.yaml`, because the recorder deletes old history after some days.
Then it fits the calibrations again. Readings in the spot itself
(`devices: { <beacon>: { <scanner>: metres } }`) win over recorded ones.
The older `medians` key holds the Talisman's readings.

## Particle filter

Each particle is one guess of where the beacon is: a floor and an x, y
position. At first, the particles are spread over the whole house. Each
tick does three steps:

1. Predict. Each particle moves at random. Most particles take a small
   step (the beacon is usually still). One in five takes a step for
   `walk_speed` times the time since the last tick, so a fast walk between
   two readings stays possible. Some of these change to the floor above or
   below. A move that leaves all the rooms of the floor is not done.
2. Weigh. For each particle, the add-on compares the distance to each
   scanner with the calibrated distance that the scanner reports. The
   error is in log distance. A distance that is too long counts less than
   a distance that is too short, because walls make BLE read too far.
   The same median comes back on many ticks, so each tick counts with the
   weight `interval_seconds / window_seconds`.
   Floors make BLE read too far, so the distances alone often cannot tell
   two floors apart. Particles on the floor of the nearest scanner get a
   small bonus.
3. Resample. The add-on draws a new set of particles. Good guesses are
   copied and bad guesses go away. 2% of the particles are drawn again at
   random over the house, so the filter recovers when it is lost.

The published floor is the floor with the most particles. The position
is the mean of the particles on that floor. The `spread` attribute (and
the Spread sensor) is the root mean square distance of those particles
from the mean: a small spread means the filter is sure. `floor_share` is
the part of the particles on that floor. The map shows a sample of the
particles as small dots.

### Backfill

When the add-on starts, and when it connects to Home Assistant again, it
asks Home Assistant for the last `backfill_minutes` of distances from the
scanners. It runs the filter over them, tick by tick, the same way as
live. So the filter starts at your real position, and does not start
with particles spread over the whole house. The median window starts
full too. The log shows a line such as
`backfill: 660 readings over 30 min, 181 ticks, now 1F (9.3, 4.5) spread 0.70 m`.
If Home Assistant has no history (for example, the recorder is off), the
filter starts cold.

When no scanner hears the beacon, the filter only predicts, so the cloud
spreads out. When the house files change, the filter starts again.

The random numbers come from a seeded generator, so the same readings
always give the same result.

## House files

The house files are in `talisman_locator/` in the Home Assistant
configuration folder (`/config/talisman_locator/`). You can edit them
with the File editor, Studio Code Server or Samba. The add-on reads them
again within one interval after a change. You do not have to restart it.
If a file does not parse, the add-on keeps the last good version and
writes the error to its log.

- `rooms.yaml`: floor heights and room polygons. A room can have
  `claim: { Hall: 0.6 }`. Then a position in the Hall that is
  0.6 m or less from this room counts as this room. A room can have
  `label: <text>`: a short name for the map.
- `scanners.yaml`: scanner positions.
- `spots.yaml`: labelled spots. Each spot has a `name`, a `room`, its
  true position `truth: [x, y, z]` (z above the 1F floor) and the median
  Bermuda distance per scanner in `medians`. The add-on fits the distance
  calibration and the fingerprints from this file. A spot with
  `calibrate: false` is a fingerprint only and is not in the distance fit.

On the first start the add-on writes these files from the shipped seed:
a fictional example house (10 m x 8 m on three floors). Replace it with
your own house. The repository does not hold any real house: your files
stay in your Home Assistant configuration folder.
It keeps the rooms, scanners and recorded spots of a version before
0.3.0 from its old configuration folder
(`/addon_configs/<id>_talisman_locator/`). After that, the files in
`talisman_locator/` are the only source. A new release never changes them.

To record a spot: put the beacon at a known place for 3 to 5 minutes,
take the median of each `sensor.<beacon>_distance_to_*` over that time,
and add a spot to `spots.yaml`. To see the leave-one-out test for your
files, run `npm run fit -- <folder>` in the repository.

### Map updates

By default the add-on draws the map again at each new estimate (every
`interval_seconds`). The option `map_min_move` (metres, default 0) makes it
wait until a device changes room or floor or moves that far from where the
map shows it; the map is still drawn at least every 5 minutes. A picture
card loads the image again at each new map and can flicker; the map card
(see Map colours) keeps the old map until the new one is ready.

### Map overlap

`map_overlap` at the top of `rooms.yaml` sets how far each floor covers
the floor below it on the map: a strip of that many metres along the back
edges (default 0.9, about 3 ft). A larger value makes the map shorter. A
floor never covers a room name of a floor below it, so a room name near
the back can keep the floors further apart.

```yaml
map_overlap: 0.9
```

### Map colours

The option `map_theme` sets the map colours: `auto` (default) follows the
dark mode of the device that shows the map, `light` and `dark` fix them.
In the Home Assistant app, a map in a picture card does not always follow
the dark mode of the app: after a refresh it can come back light.

The map card fixes this. It puts the map in the page and gives it the dark
mode of Home Assistant, so each new map has the colours of the dashboard.
The add-on copies the card to `www/talisman-locator/` in the Home
Assistant config when it starts. To use it:

1. Go to **Settings → Dashboards → ⋮ → Resources** and add
   `/local/talisman-locator/talisman-map-card.js` as a JavaScript module.
   After an update of the add-on, add `?v=<version>` to the URL (for
   example `?v=0.8.0`) so the app loads the new card.
2. Show the map with the card, with `map_theme: auto`:

```yaml
type: custom:talisman-map-card
entity: image.talisman_locator_map_of_all_devices
```

### Map rotation

`map_rotation` at the top of `rooms.yaml` turns the house around on the
map: 0, 90, 180 or 270 degrees. The house turns, not the picture: the
floors still stack from the bottom up and the text stays upright. With 180,
the corner with the largest x and y comes to the top left. Each step of 90 turns the map
clockwise: to turn it 90 degrees to the left, subtract 90.

```yaml
map_rotation: 180
```

## Limits

- The particle filter knows the rooms but not the walls between rooms.
  A particle can go straight from one room to the next room on the same
  floor.

- The front (street side) of 2F and 3F has no scanners. The solver
  cannot put the beacon there. Only a fingerprint match can name those
  rooms. Add scanners there to fix this.
- The shipped calibration comes from 9 labelled spots, plus 2
  fingerprint-only spots. Leave-one-out test (solver only): room
  correct 10 of 11, floor correct 11 of 11, median error 1.8 m.

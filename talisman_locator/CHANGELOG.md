# Changelog

## 0.1.1

- Run node as the container entry point, not under s6. The Supervisor
  token did not reach the process, and the MQTT service request failed
  with 403.
- Show the Supervisor error body in the log.

## 0.1.0

- First version: median window, per-scanner calibration, floor-first
  trilateration, room snap, fingerprint match, MQTT discovery.

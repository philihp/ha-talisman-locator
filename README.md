# Talisman Locator add-on repository

Home Assistant add-on that locates a BLE beacon from Bermuda distance
sensors. See [talisman_locator/DOCS.md](talisman_locator/DOCS.md).

## Install

1. In Home Assistant, go to **Settings → Add-ons → Add-on store**.
2. Open the menu (three dots) and select **Repositories**.
3. Add `https://github.com/philihp/ha-talisman-locator`.
4. Install **Talisman Locator** and start it.

## Development

```sh
cd talisman_locator
npm install
npm test        # unit tests and an end-to-end test with a fake Supervisor
npm run fit     # leave-one-out test of the shipped seed (add -- <folder> for your own house files)
```

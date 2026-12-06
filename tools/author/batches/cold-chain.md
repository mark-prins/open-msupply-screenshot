# Batch notes: cold chain (equipment, monitoring, sensors)

Read `tools/author/BRIEF.md` first. These notes add to it and win where they
differ. The brief's records table is for outbound shipments; use the one below.

## Server and version

A fresh docs stack started by `tools/local-stack.sh` (e2e datafile +
`tools/overlay.json`, then `tools/seed-docs.mjs`):

```
export OMS_URL=http://localhost:3143 OMS_USERNAME=Admin OMS_PASSWORD=pass
```

Not :3142 (the older stack, without these records). It runs the monorepo's
**develop** frontend, newer than the demo server, and it is a **central
server**. The docs text and old images describe the previous client, so
expect renamed buttons and removed or moved controls: describe them in `notes`
(they feed a docs-text PR), do not fake them.

## Store and routes

`GRY`. Equipment `cold-chain/equipment`, equipment detail
`cold-chain/equipment/<id>` (open it from the list, do not hard-code ids),
monitoring `cold-chain/monitoring` (chart, breaches and log views), sensors
`cold-chain/sensors`. Find the rest (tabs, URL state, filter fields) from the
client source: `frontend/src/sections/cold-chain-equipment`,
`cold-chain-monitoring`, `cold-chain-sensors`. Check which filter fields each
list's URL state supports before relying on `filter:`.

The cold-chain breach banner is hidden by default config. For a shot that
documents the banner or notification itself, check how the config hides it
and override that for the shot only.

## Records

The seed renames the e2e equipment and sensors and resends the readings with
realistic values. Breach timing is relative to stack start (`now`).

| Record | Find it by | What it is |
|---|---|---|
| Solar fridge | asset number `GRY-CCE-001` | Dulas VC60SDD (catalogue backed), in Vaccine store A, Functioning. |
| Fridge with history | `GRY-CCE-002` | Haier HTCD-160-SDD fridge-freezer (catalogue backed, has storage capacity properties), locations Fridge 2 (+5°C) and Fridge 2 freezer (-20°C). Status history: Needs servicing (95 days ago) > Not functioning, Door seal damaged (60) > Functioning, with a service report PDF (52) > Functioning (today). Documents tab: `installation-certificate-HTCD160.pdf`. Use it for the detail view, status log tab, documents and the status update window. |
| Back-up ILR | `GRY-CCE-003` | Nilkamal RCB324SS, Fridge 3 (+5°C), Not in use. |
| Cold room | `GRY-CR-001` | No catalogue item, Store room 1, Functioning but needs attention. Temperature mapping entries (40 days ago and an older 2024 one whose comment is test text: avoid showing that row if you can). Use it for the temperature mapping shots. |
| Freezer room | `GRY-FR-001` | Store room 2, Decommissioned. |
| New fridge | `GRY-CCE-004` | Annex, Not in use (Awaiting installation), no serial. |
| Sensors | `Cold room`, `Fridge 1 (+5°C)`, `Fridge 2 (+5°C)`, `Fridge 3 (+5°C)`, `Vaccine store A`, `Vaccine store A, back shelf`, `Spare sensor` | Active Blue Maestro sensors; 19 more are retired (inactive, hidden by the default active-only list). |
| Readings and breaches | sensor `Cold room` (48 hours) and `Fridge 2 (+5°C)` | Cold room: an ongoing hot breach (began about 30 hours before stack start), an ended hot one, an unacknowledged ended hot one, and an acknowledged cold one with a comment. Fridge 2: a cold breach about 20 hours before start. Fridge 3: 24 short hot breaches 5 to 7 days ago (the "too much data" case). |

## Never save

Same rule as the brief: open windows and editors, type values, capture, leave
them unsaved. In particular:

- Create asset, update status, add a temperature mapping, acknowledge a
  breach, edit a sensor: open, fill in, capture, Cancel. Never press Save,
  never press Enter in a field. Acknowledging changes the breach for every
  other shot.
- Delete equipment: open the confirmation, capture, Cancel.
- Import equipment or a fridge tag file: open the window or the chooser
  button state, capture, close it. Do not upload a file. Export: capture the
  button, do not depend on a download. If the shot needs an import result
  (errors, warnings, a new sensor), mark it `failed` and say what file and
  state it needs.
- Barcode scan: the camera scanner only exists on Android. Mark camera-only
  shots `failed` if there is nothing to show.

If a shot needs a record in a state the table above does not give, mark it
`failed` with exactly what it needs.

## Output

Recipes in `work/cold-chain/authored-<letter>.yaml`, captures in
`work/cold-chain/out`, results in `work/cold-chain/results/<id>.json`.

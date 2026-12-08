# Batch notes: leftovers (catalogue, cold chain, dispensary, distribution, inventory)

Read `tools/author/BRIEF.md` first. These notes add to it and win where they
differ. The brief's records table is for outbound shipments; ignore it.

## Server and version

The docs stack from `tools/local-stack.sh` is already running:

```
export OMS_URL=http://localhost:3143 OMS_USERNAME=Admin OMS_PASSWORD=pass
```

Not :3142. It runs the monorepo's **develop** frontend (newer than the demo
server) and it is a **central server**, already initialised. The docs text and
old images describe the previous client: describe renamed, moved or missing
controls in `notes` (they feed a docs-text PR), do not fake them. Other agents
capture against the same server at the same time.

Store `GRY` (Gryffindor District Store) unless a shot needs another. Other
stores: ENC Riverside Clinic (dispensary, patient programs), EVAX Hillside
Health Centre (dispensary, vaccines, GAPS forecasting), FEAT. The display names
come from `tools/overlay.json` and the records from `tools/seed-docs.mjs`,
`tools/approvals.sql`, `tools/programs.sql` (sites 4, 6, 7). Read the seed when
you need to know what exists. Keep `E2E …` rows out of view where you can.

## Bundles

`work/leftovers/<id>.md`, built from the current docs pages. Bundles marked
"hand-written" have `route: TODO` / `region: TODO`: work those out from the
client source (`frontend/src/sections/…`, routes in the router).

- Several images are **shared list controls** used on many pages (pagination,
  rows per page, export button, filter button). Check whether
  `shots/*.yaml` already has a recipe for the same control on another page
  (grep the image name and the control's test id): if so, port it to this
  page's list and file.
- Images of the **mSupply desktop app**, Windows dialogs, printed labels,
  phones, Grafana or other external tools: `capture: manual` with a note saying
  exactly what the image needs, no recipe.
- Screens that need data the stack does not have: mark `failed` with exactly
  what record/state is needed (it goes into the seed in a retry round). Do not
  create it through the UI.

## Never save

Open windows and editors, fill, capture, Cancel. No saved records, settings,
preferences, translations, imports, sync, password or language changes; no
deletes (open the confirmation, capture, Cancel); never press Enter in a
dialog field. Changing a view toggle or a filter in the URL is fine.

## Output

Recipes in `work/leftovers/authored-<letter>.yaml`, captures in
`work/leftovers/out`, results in `work/leftovers/results/<id>.json`. Only write
your own letter's file. Use a `# ok|partial|failed|manual: note` comment above
each shot, as in `shots/programs.yaml`.

## Hints

- Most of these are images the earlier batches skipped. Their pages already
  have recipes in `shots/catalogue.yaml`, `cold-chain.yaml`,
  `dispensary-prescription.yaml`, `distribution-customers.yaml`,
  `outbound-shipment.yaml`, `stock-view.yaml`, `stocktake.yaml`,
  `locations.yaml`: read the relevant file first (its comments say why a shot
  was skipped) and reuse its records and selectors.
- Shared list controls: one recipe per *file* (each page bundle has its own
  copy of e.g. `list_pagenumbers.png`), on that page's list.
- Cold chain GAPS (`coldchain/gaps`): GAPS forecasting at EVAX (seed:
  vaccine courses with GAPS on, demographics). Find the GAPS screens in the
  client (`frontend/src/sections/…` for gaps / forecasting / demographics).
- Import fridge-tag / CCE import results that need a file upload: the select
  step may be capturable; results that write data are `manual` (already
  marked for some).
- Cold chain notifications: the breach banner is hidden by default config;
  see `shots/cold-chain.yaml` for how to unhide it per shot.
- Dispensary patients: `fetch_patient_done.png` needs a remote patient
  lookup (central patient search). Check whether it is honest on a central
  server.
- `store-pref-issue-in-foreign-currencies.png`, `holdcheckbox.png`,
  `is_msupplystoreicon.png` may be mSupply desktop images.

# Batch notes: settings and sync (configuration, devices, display, support, synchronisation settings, the sync page)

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

`work/settings/<id>.md`, built from the current docs pages. Bundles marked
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

Recipes in `work/settings/authored-<letter>.yaml`, captures in
`work/settings/out`, results in `work/settings/results/<id>.json`. Only write
your own letter's file. Use a `# ok|partial|failed|manual: note` comment above
each shot, as in `shots/programs.yaml`.

## Hints

- Settings routes under `settings/` (and the admin menu). `admin_nav.png` /
  `admin_collapsed.png` appear on several pages: one recipe per file.
- Display: custom logo and theme editors, language: open, capture, Cancel.
  Never change the language or upload a logo.
- Devices: label printer settings, barcode scanner. A connected scanner needs
  hardware or the Android app: say so and mark `manual` if unreachable.
- Support: server log viewer, select a log file, log contents, download
  database (do not download if it triggers a file save; capture the button).
- Sync page and footer sync status: sync status modal, sync settings. Never
  press Sync now and never save sync settings. Sync badge states (connection
  error, error, in progress) may not be reachable on this server without
  faking: check the client for a state you can reach honestly (e.g. a remote
  URL that fails is NOT allowed, because it changes settings); otherwise
  `manual` with what the image needs.
- Configuration: GAPS configured / unconfigured, supply levels: the stack has
  GAPS data at EVAX (see the cold-chain/programs seed sections).

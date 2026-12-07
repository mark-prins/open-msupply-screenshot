# Batch notes: getting started (tutorial, home, reports, central server, mobile, v3 upgrade guide)

Read `tools/author/BRIEF.md` first. These notes add to it and win where they
differ.

## Server and version

The docs stack started by `tools/local-stack.sh` is already running:

```
export OMS_URL=http://localhost:3143 OMS_USERNAME=Admin OMS_PASSWORD=pass
```

Not :3142. It runs the monorepo's **develop** frontend (newer than the demo
server) and it is a **central server**, already initialised. The docs text and
old images describe the previous client: describe renamed or moved controls in
`notes` (they feed a docs-text PR), do not fake them.

Store `GRY` (Gryffindor District Store) unless a shot needs another. Admin has
eleven stores, so the store picker shows its search.

## Bundles

`work/getting-started/<id>.md`. Some bundles were written by hand because the
image had no stub in the manifest: their stub says `route: TODO` and
`region: TODO`, and you work those out. `dashboard`'s image now lives at
`content/docs/getting-started/home/images/dashboard.png` (the manifest still
says `dashboard/`); keep the bundle's `file`.

`sync-steps-v6` is a diagram: write `capture: manual` with a note, no recipe.

## Things to know

- **App chrome already done:** `shots/distribution.yaml` has `app-footer`
  (the footer with labels), whose `file` is this batch's `footer.png`. Read
  it: reuse its selectors; for `footer` itself, port it into your file
  (same id `footer` is fine; note that `app-footer` exists).
- **Logged-out screens** (`log-in`, `log-in-error`, `store-selection`,
  `mobile-login`): the runner logs in before every shot. Log out with steps
  (the user menu in the footer has a sign-out item; find its test id in
  TESTIDS.md) and wait for the login form. For the error, fill a wrong
  password and submit: a failed login is harmless. Never type the real
  password into a recipe beyond what the runner does.
- **Store selection:** check how the client picks a store after login (a
  store picker page or the footer store switcher) in the source.
- **Keyboard shortcuts / command palette:** `cmd_k` is the command palette
  (Ctrl/Cmd+K). `press:` takes Playwright key names (`Control+k`).
- **Reports:** the report list and a standard report (stock status) are in the
  e2e data; open a report's filter window, capture, Cancel. Do not depend on a
  download or a print dialog.
- **Central server shots:** this stack is the central server, so the
  "central server" indicator and central-only screens are reachable. For
  `only_allowed_on_central` the old image shows a message on a remote site;
  if it can't be shown here, say so and mark `failed`.
- **Initialisation and upgrade screens** (`central-init-*`,
  `remote-init-*`, `mobile-initialisation`, `mobile-server-selection`,
  `mobile-welcome`): these need an uninitialised server or the Android app.
  Check the client source for a route that renders them on an initialised
  server (do not re-initialise or change sync settings). If there is none,
  write `capture: manual` with exactly what is needed. The sync settings
  window and site management (`remote-upgrade-sync-*`,
  `site-management-sites-list`, `clear-hardware-id-modal`) may be reachable
  on the central server: open, capture, Cancel. Never save sync settings,
  never clear a hardware id, never press a sync button.
- **Mobile shots:** the Android app wraps the same web client. Where a mobile
  image is a web-client screen, you may set a phone-sized viewport if the
  tool supports it (check README / `_schema.yaml`); otherwise mark manual.
- **Language picker** (`footer_select_language`): open it, capture, press
  Escape. Do not change the language.

## Never save

Same rule as the brief: open, fill, capture, Cancel. No logging in as
another user, no password or settings changes, no sync.

## Output

Recipes in `work/getting-started/authored-<letter>.yaml`, captures in
`work/getting-started/out`, results in `work/getting-started/results/<id>.json`.

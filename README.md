# Open mSupply screenshot tool

Captures documentation screenshots from a running Open mSupply web client, in
every language the docs are published in, cropped to the region of the screen
the documentation actually shows, with arrows and callouts drawn on.

Rewritten for Playwright and the **new** web client (CSS modules, native
`<dialog>`, store-scoped routes). The previous Selenium version targeted the
MUI client and its `/distribution/outbound-shipment` style URLs, which no longer
resolve.

## Quick start

```bash
yarn install
export OMS_URL=https://release-demo-open.msupply.org
export OMS_USERNAME=Documentation
export OMS_PASSWORD=...          # never commit this
yarn stores                   # list store codes on the server
yarn shoot --lang en --only outbound --headed
```

Credentials are read from the environment only. Nothing in `config.json` holds a
password.

## Commands

| Command | Does |
|---|---|
| `yarn shoot` | every shot, every language, into `images/<lang>/` |
| `yarn shoot --lang fr` | one language |
| `yarn shoot --only outbound` | shots whose id contains a string |
| `yarn shoot --tag replenishment` | shots carrying a tag |
| `yarn shoot --file shots/dispensary.yaml` | only the shots in one definition file (also `yarn shoot dispensary.yaml`); combines with `--only`, `--tag`, `--lang` |
| `yarn shoot --headed` | watch the browser |
| `yarn shoot --in-place` | write over the images in the docs repo (English only) |
| `yarn shot-list` | print the shot list without running |
| `yarn stores` | list store codes |
| `yarn import-manifest <manifest.yaml>` | generate shot stubs from the docs catalogue |

## How a shot is defined

Shot definitions live in `shots/*.yaml`. `shots/_schema.yaml` is the full
reference; `shots/distribution.yaml` is a worked set covering every region and
annotation type. The short version:

```yaml
- id: outbound-add-item-modal
  file: content/docs/.../images/os_additem.png   # where it lives in the docs
  route: distribution/outbound-shipment          # store id is added automatically
  store: STR-BDR-DST
  region: modal                                  # what to crop to
  openFirstRow: true                             # open a record rather than hard-code an id
  steps:
    - click: '[data-testid="add-item-button"]'
    - waitFor: 'dialog[open]'
  annotate:
    - type: arrow
      to: '[data-testid="item-search-input"]'
      from: above-right
      text: Start typing to filter by name
```

## Steps: getting the screen into the right state

Most documented screenshots are not of a bare route. They show a dialog open,
a dropdown expanded, two rows ticked, a field half filled in. A shot therefore
carries a `steps:` list that runs after the page loads and before the capture.

Every shot executes in this fixed order:

```
reset browser storage → navigate to route → dismiss stray overlays → hide banners
  → openRow / openFirstRow → steps → hide banners again → annotate → capture
```

So `openFirstRow` has already opened a record by the time `steps` run, and the
annotation overlay is drawn on whatever state the steps leave behind.

### Opening the right record

`openFirstRow: true` opens whatever sorts first, which is often the wrong kind
of record (a Shipped shipment when the shot needs an editable one). Narrow the
list first with `filter:`, through the app's own URL state, so the record you
want is the first row:

```yaml
route: distribution/outbound-shipment
filter: {theirReference: {equalTo: docs-lines}}
openFirstRow: true
```

`filter` is the list's GraphQL filter input written as YAML (`equalTo`,
`equalAny: [NEW]`, `like`…). Filter on record data – a seeded `docs-…`
reference or an invoice number – rather than on status alone, which shifts as
soon as another New record appears. On a list shot the filter chip shows in
the capture, which is right when the docs are about filtering.

Where a table has no URL filter (a table inside a dialog), `openRow:
'<selector>'` opens the first row matching a selector instead. A selector that
is not itself a `table-row` is narrowed to the rows containing it, and the row
is opened by its number or code cell, because the centre of a row can land on
an interactive control.

### The common case: a modal

```yaml
- id: outbound-add-item-modal
  route: distribution/outbound-shipment
  store: STR-BDR-DST
  region: modal                 # crops to dialog[open]
  openFirstRow: true            # the button lives on the detail view, not the list
  steps:
    - click: '[data-testid="add-item-button"]'
    - waitFor: 'dialog[open]'
```

`region: modal` already resolves to `dialog[open]`, so once the step has opened
it the crop finds it with nothing more to say. Keep the `waitFor` — without it
the capture can race the dialog's render.

### Vocabulary

| Step | Does |
|---|---|
| `click: '<selector>'` | click an element |
| `hover: '<selector>'` | hover — tooltips, the status-history popup |
| `fill: {selector, text}` | type into a field |
| `select: {selector, option}` | open a dropdown, then click `option` inside its `[role="menu"]` |
| `check: '<selector>'` | tick a checkbox |
| `press: Escape` | press a key. Avoid `Enter` inside a dialog: line editors treat it as Save. Use `ControlOrMeta+k` for Ctrl/Cmd shortcuts: `Control+k` does nothing on macOS |
| `keyDown: Alt` / `keyUp: Alt` | hold a key down, for UI that only shows while it is held (shortcut badges). Held keys are released after the capture |
| `waitFor: '<selector>'` | wait until visible |
| `waitForHidden: '<selector>'` | wait until gone |
| `networkIdle: true` | wait for in-flight requests to finish — use after a click that loads data |
| `wait: 400` | milliseconds — for animation the selectors can't see; **not** for data loading |
| `scrollTo: '<selector>'` | scroll into view |
| `openDetailPanel: true` | open the right-hand "More" panel (needed for `panel` shots) |
| `selectRows: 2` | tick the first N table rows – for bulk-action-bar shots |
| `selectRows: {count: 2, where: '<row selector>'}` | tick the first N rows that match – e.g. only New ones |
| `openRow: '<selector>'` | open the first list row matching a selector (also a shot-level field); prefer `filter:` + `openFirstRow` where the list has a URL filter |
| `blur: true` | move focus off the active control, so no focus ring is captured |
| `hide: '<selector>'` or a list | hide elements, and the wrappers they are the only child of, for this shot |
| `textClick: 'Log in'` | click by visible text — **avoid**, see below |

Steps chain, so a deeper state is just a longer list:

```yaml
steps:
  - click: '[data-testid="add-item-button"]'
  - waitFor: 'dialog[open]'
  - click: '[data-testid="item-search-input"]'
  - fill: {selector: '[data-testid="item-search-input"]', text: 'Amox'}
  - wait: 500
```

### Rules

**Selectors must be test ids or structure, never visible text.** The same steps
replay in English, French, Spanish and Portuguese, and `textClick: 'Add item'`
finds nothing on the French run. Nearly every toolbar and dialog control has a
`data-testid` — `add-item-button`, `dialog-button-ok`,
`status-change-button-dropdown`, `filters-menu` — so this is rarely a
constraint. `textClick` exists for the one-off where it genuinely isn't.

**Steps are per shot, not shared.** Ten shots of the same dialog each carry the
same two lines. That's deliberate — a shot should read as a complete recipe.
If it gets tedious, a `defaults:` block at the top of a file merges into every
shot in that file, so a file that is all one modal can declare `steps` once.

**Wait for content, not containers.** A table renders empty and fills in when
its query returns, so `waitFor: 'div[data-datatable]'` is satisfied before any
rows exist. Wait for a row instead — `waitFor: 'dialog[open]
[data-testid="table-row"]'` — or use `networkIdle: true` when you don't know
what the data looks like. Reach for `wait: N` only for animation; if you find
yourself adding `wait: 2000` to make a capture come out right, that's the
signal you're waiting for the wrong thing.

**A step that fails fails the shot, not the run.** The runner reports it,
moves on, and exits non-zero at the end.

## Recording a shot instead of writing one

```bash
yarn record dispensary/patients --store STR-BDR-HCC
yarn record manage/stores --server central
```

Opens the app in a visible browser with a small authoring panel in the corner.
**It starts recording immediately** — the actions you take to reach the screen
are the shot's steps, so there is nothing to switch on first. The panel header
is red while recording and grey when paused. Four modes:

| Mode | What happens |
|---|---|
| **Record** (default) | Use the app normally. Clicks become `click:` steps, typing becomes a single `fill:` per field, Enter becomes `press: Enter`. If a click opens a dialog or menu, the matching `waitFor:` is added for you. Clicking a table row that opens a record becomes `openFirstRow: true`. |
| **Region** | Hover the page. Every capture region under the cursor is outlined and named — `region: modal`, `region: filter-bar` — smallest first. Anything that isn't a named region is offered as a `clip:` on that element. Click to choose. |
| **Annotate** | Pick a type (arrow, ring, box, label, number) and, where relevant, a `from` direction. Click the element to anchor to — the annotation is saved on the click. Arrow captions, label text and arrow length are edited in the panel's annotation list afterwards. The preview is drawn by the **same code `yarn shoot` uses**, so it is exactly what will be captured. |
| **Pause** | The app behaves normally and nothing is recorded — for actions you do *not* want replayed, like dismissing a banner or exploring. Anything done while paused is lost, so saving a dialog or menu shot with no steps produces a warning. |

Keyboard shortcuts — `Ctrl+Alt+R` record, `G` region, `A` annotate, `P` pause,
`S` save — do the same as the buttons. Use them while a dialog or menu is open:
the panel moves inside an open dialog so clicking it is safe, but menus close
on any outside click, and a key press doesn't count as one.

**Save** writes `shots/recorded/<id>.yaml`; **Done** closes. The panel lists every
step and annotation with a `×` to remove it, and shows the shot's YAML shape
as it grows.

Two honesty rules the recorder enforces:

- Every selector it emits prefers a `data-testid`. When an element has none —
  a nav leaf, a bare heading — it falls back to a structural path and marks it
  **red** in the panel, and the saved file starts with a comment counting the
  fragile selectors. Those are the ones that will break when the layout changes.
- Password fields are never recorded.

The recorder holds the shot in Node, not in the page, so a full navigation
mid-recording loses nothing — the panel is rebuilt from Node's copy.

## Cropping

`region` names the part of the screen to capture. The selectors were verified
against the live demo at 1440x900 on 2026-09-10 (client `v0.0.368-rc0`):

| Region | Selector |
|---|---|
| `full` | *(viewport screenshot)* |
| `content` | `div[class^="_main_"]:has(> div[class^="_content_"])` |
| `content-top` | `div[class^="_page_"] > div[class^="_main_"] > header` — breadcrumb + action buttons; **not** the filter bar |
| `filter-bar` | `div[class^="_toolbar_"]:has([data-testid="filters-menu"])` — search/filter bar above a table |
| `detail-header` | `… > header div[class^="_toolbar_"]` — the field row; **detail views only** |
| `tab` | `div[class^="_list_"]:has(> [data-testid^="tab-"])` |
| `footer` | `[data-testid="table-footer"]:has([data-testid="status-crumbs"])` – hold, status crumbs, confirm |
| `footer-app` | `[data-testid="app-footer"]` — store, user, sync |
| `nav` | `[data-testid="drawer"]` |
| `panel` | `[data-testid="detail-panel"]` |
| `panel-part` | `[data-testid^="panel-section-"]` |
| `modal` | `dialog[open]` — every modal is a native `<dialog>` |
| `menu` | `[role="menu"], [popover]:popover-open` |
| `toast` | **unconfirmed** — see `src/regions.js` |
| `nav-part`, `modal-part`, `content-part`, `control` | supply `clip:` per shot |

CSS-module class names carry a build hash, so all structural selectors
prefix-match. Anything with a `data-testid` uses it instead.

Several regions only exist on one kind of page. `detail-header`, `tab` and
`footer` are parts of an opened record — on a list route they resolve to
nothing, so set `openFirstRow: true`. `panel` is closed until a step opens it.
When a region isn't found the error says which of these applies.

`pad` widens the crop; it defaults to 24px when a shot has annotations so a ring
drawn just outside a button is not sliced off. It can be set per side, and sides
left out are 0, so a caption beside a narrow dialog does not force a huge crop
all round:

```yaml
pad: {top: 8, right: 280, bottom: 8, left: 8}
```

`clip` can be a list. The crop is then the union of every element's box – for
"the field and its open dropdown" or "the menu and the button that opened it":

```yaml
clip: ['[role="menu"]', '[data-testid="status-change-button-main"]']
```

### Targeting one cell, one row

`[data-testid="cell-firstName"]` matches every row. To pick one, `clip:` and
the annotation anchors (`to:`, `around:`, `at:`) all accept Playwright's
selector extensions, so three shapes are available:

```yaml
# by position - simplest, wrong row if the data or sort changes
clip: '[data-testid="table-row"]:nth-child(2) [data-testid="cell-firstName"]'

# by the cell's content
clip: '[data-testid="cell-firstName"]:text-is("Schendrik")'

# by a stable identifier elsewhere in the same row - usually the right one
clip: '[data-testid="table-row"]:has([data-testid="cell-code"]:text-is("PT001")) [data-testid="cell-firstName"]'
```

The "never match on text" rule is about **UI labels**, which are translated.
Record **data** — a patient name, an item code — is the same in every
language, so matching on it is language-safe. Its weakness is different: it
breaks when the demo database is refreshed and that record is gone. Anchoring
on an identifier column (the third form) survives re-sorting and edits and only
breaks if the record itself is deleted.

## Arrows and callouts

Annotations are **not** baked into the PNG by hand. Each one is anchored to a
selector and drawn as SVG in the page immediately before the capture, so the
arrow follows the button it points at — across releases, and across all four
languages, where a translated label changes the button's width.

```yaml
annotate:
  - type: arrow   to: '[data-testid="new-shipment-button"]'  from: below-left  length: 100
  - type: ring    around: '[data-testid="add-item-button"]'
  - type: box     around: '[data-testid="status-crumbs"]'
  - type: label   at: '[data-testid="store-selector-trigger"]'  from: above  text: Current store
  - type: number  at: '[data-testid="tab-details"]'  index: 1
```

`from` is one of `left right above below above-left above-right below-left
below-right`. Arrows are drawn with a slight bow so they read like the
hand-drawn ones already in the docs, in the same orange (`#e35f2a`, override in
`config.json`).

The overlay is rendered as a `popover` so it enters the top layer. Native
`<dialog>` elements are also top-layer, so a plain high-`z-index` div would be
painted underneath them — verified, this approach paints above an open dialog.

## Output layout

The filename is the same in every language; only the folder changes.

```
images/
  en/outbound-goto.png
  fr/outbound-goto.png
  es/outbound-goto.png
  pt/outbound-goto.png
```

So a locale can be diffed against another, or cleared and re-shot, in one go.
`--out-dir` changes the root.

The name is the shot **id**, not the original docs filename. Docs basenames are
only unique within their page bundle - `export.png` occurs 8 times across the
catalogue, and 18 basenames collide in total - so a flat per-language folder
keyed on them would silently overwrite 32 captures. Shot ids are unique.

`--in-place` writes over the actual file in the docs repo instead, using the
`file:` recorded on the shot. It stays English-only: the translated pages share
the same image files, so writing a French capture over one would break the
English page.

## Migrating the existing catalogue

`msupply_docs/screenshots/manifest.yaml` records the route and region for all
734 images in the documentation. The importer turns that into shot stubs:

```bash
yarn import-manifest ../msupply_docs/screenshots/manifest.yaml
```

Current output: **632 shots** across 16 files in `shots/generated/`, 102 skipped
as not-a-web-client-screen. Of those 632:

- **149 need a `clip` selector** — the `content-part`, `modal-part` and
  `control` shots, where the catalogue records *what* is shown but not which
  element to crop to.
- **135 need annotation coordinates** — the importer marks them `TODO` with the
  description of what the existing image has drawn on it. Someone has to open
  the current image and translate the arrow into an anchor plus a direction.

Promote entries from `shots/generated/` into `shots/` as you verify them; the
importer never touches `shots/` itself.

## Local server (recommended)

`tools/local-stack.sh` boots a throwaway sqlite server and the Solid frontend
from the Open mSupply monorepo (default `~/GitHub/open-msupply-internal`, or
`OMS_DIR`), with the e2e reference data plus a docs overlay, and seeds it.
Identical data every run, no demo outages, and shots that open dialogs or tick
rows cannot disturb anyone.

```bash
tools/local-stack.sh              # server :9984, front end :3142; Ctrl+C stops and deletes it
```

In order, it:

1. merges [`tools/overlay.json`](tools/overlay.json) onto a **copy** of the
   monorepo's `server/data/e2e` datafile, with the monorepo's own
   `scripts/e2e/apply-overlay.mjs`. The overlay holds the central data the API
   cannot create (insurance providers, a name joined to a store). The shared
   datafile is never changed, so the e2e suites never see the overlay;
2. restores the copy into its own database (dates refreshed to today, sync off);
3. starts the server and the frontend (the e2e runner's cached server build
   when there is one for the current source, else `cargo build`);
4. runs the e2e suites' `data-setup` project (the stock and documents the
   suites expect), then `tools/seed-docs.mjs`.

`SERVER_PORT` / `FE_PORT` move it (the server also takes the port after its
own); `NO_SEED=1` skips step 4. Logs are in `work/stack-logs/`. Then, in
another terminal, with the e2e datafile's login (`Admin` / `pass`, store `GRY`):

```bash
export OMS_URL=http://localhost:3142 OMS_USERNAME=Admin OMS_PASSWORD=pass
yarn shoot --file shots/inbound-shipment.yaml --lang en
```

Add store-local records (shipments, orders, policies, uploads) to
`tools/seed-docs.mjs`; add to the overlay only what the API cannot make, with a
`why` on each entry.

`tools/seed-docs.mjs` adds the records the e2e seed does not have, each tagged
with a `docs-…` reference so a recipe can open it with
`filter: {theirReference: {equalTo: docs-…}}` + `openFirstRow`. Today, all
outbound shipments at GRY:

| Reference | State |
|---|---|
| `docs-lines` | New, four allocated lines and a placeholder line |
| `docs-picked` | Picked, two lines |
| `docs-master-list` | New, one placeholder line per District Store master-list item |

And at GRY, which is a dispensary-mode store: patients `DOCS-PAT-01`–`04` with
realistic names, and prescriptions (route `dispensary/prescription`):

| Reference | State |
|---|---|
| `docs-rx-lines` | Picked, three lines (adding lines moves a prescription to Picked) |
| `docs-rx-empty` | New, no clinician, no lines |
| `docs-rx-picked` / `docs-rx-verified` / `docs-rx-cancelled` | in that status |
| `docs-rx-patient-changed` / `docs-rx-clinician-changed` | the result of a header-picker change, which saves at once |

And inbound shipments (route `replenishment/inbound-shipment`), from the external
supplier Banner Pharmacaps Ltd unless noted. Receiving adds stock, so these use
only items no other recipe shows:

| Reference | State |
|---|---|
| `docs-in-lines` / `docs-in-empty` | New, three lines / no lines |
| `docs-in-delivered` / `docs-in-received` / `docs-in-verified` | in that status |
| `docs-in-master-list` | New, one zero-pack line per District Store item |
| `docs-in-foreign-currency` | at **FEAT**, from Zz Storeless Supplier, in AUD |
| `docs-in-transfer-delivered` | an e2e transfer from General Warehouse, taken off hold and moved to Delivered |
| `docs-in-transfer-received` | another such transfer, moved to Received |
| `docs-in-documents` | New, one line, one uploaded PDF |
| `docs-in-po-first` / `docs-in-po` | external inbound shipments made from the Sent purchase order `docs-po-delivered`: Received, and New |
| `docs-in-linked` | at **FEAT**, from General Warehouse, linked to the Sent internal order `docs-io-linked` |

Also: purchase order `docs-po-open` (Sent, nothing delivered) at GRY; internal
order `docs-io-open` (Sent, unlinked) at FEAT; outbound `docs-foreign-currency`
at FEAT, to E2E Facility Customer in AUD; insurance policies for DOCS-PAT-03
(two) and DOCS-PAT-04, applied on `docs-rx-verified`; directions on two
`docs-rx-lines` lines; and throwaway prescriptions `docs-rx-delete-1`, `-2` and
`docs-rx-delete-line`, which the delete-result recipes delete (rerun the seed
to make them again).

Add to its lists (`OUTBOUND`, `PRESCRIPTIONS`, `INBOUND`, `PURCHASE_ORDERS`, `INTERNAL_ORDERS` and so on) as shots need more.

Known data limits: names are e2e test data (`E2E Facility Customer`,
`Zz E2E Items …`, batches `e2e-…`), and the footer shows a growing
"records queued" count.

### Writing recipes with an agent

`tools/author/` holds a prototype for having Claude write the recipes:

- `bundle.mjs --route <route>` writes one context file per stub (the stub, the
  catalogue entry, the docs text around the image, the old image's path).
- `BRIEF.md` is the instruction file an authoring agent follows.
- `contact-sheet.mjs <batch dir>` builds an old-versus-new review page.
- `batches/<batch>.md` holds per-batch notes (store, seeded records, version
  differences) an agent reads after the brief.
- `bundle.mjs --include-done` also bundles shots that already have a recipe,
  with that recipe attached, for porting.
- `promote.mjs <batch dir> shots/<file>.yaml --header <file>` merges a batch's
  recipes into one shot file, with each shot's review note as a comment.

## Which server

| | |
|---|---|
| Remote site | `https://release-demo-open.msupply.org` |
| Central server | `https://release-demo-open.msupply.org:8888` |

Routes are store-scoped (`/{storeId}/distribution/outbound-shipment`) and the
runner resolves the id from the store code. Which store matters:

- `/dispensary/*` needs a dispensary-mode store (`STR-BDR-HCC`).
- `/manage/*`, `/programs/*`, `/catalogue/assets/log-reasons`,
  `/replenishment/purchase-order` only exist on the **central** server; from a
  remote site they redirect to the Dashboard.
- `sync` is not a route — sync lives in the app footer.

## Image size

The docs site gives images `max-width: 100%` and nothing else, so **an image
is displayed at its pixel width** until it reaches the content column (754px at
a 1440px window). The PNG's size is therefore how big the screenshot looks.

| Setting | Where | Default | Does |
|---|---|---|---|
| `scale` | `config.json`, or per shot | `1` | `1`: one pixel per CSS pixel, the size it is in the app. `2`: twice that, for a deliberately zoomed-in shot of a small control. |
| `maxWidth` | `config.json` | `1500` | A `scale: 2` shot wider than this is captured at scale 1 instead, with a note in the log. |

The browser still renders at `deviceScaleFactor: 2`; a scale-1 image is
downsampled from that, which keeps small text crisper than rendering at 1x.
Full-window shots come out 1440px wide and the column shows them at about
half size, so they stay sharp on retina screens. The log prints each image's
width and scale.

## Determinism

- Output size: see [Image size](#image-size).
- Fixed 1440x900 viewport at `deviceScaleFactor: 2`. The client is responsive
  and collapses the drawer below roughly 1000px, which matches none of the
  documented screenshots.
- Animations and transitions disabled, caret hidden.
- Locale pinned to `en-GB`, timezone to `Pacific/Auckland`, so dates are stable.
- The footer's sync time ("just now" / "last synced 34 min ago") is **frozen**
  to `just now` before capture, so it looks real but the PNG doesn't change
  every run. Set `noFreeze: true` on shots that are *of* the sync widget, or
  override with your own `freeze: [{selector, text}]` list.
- Solid-colour masking (`masks: [...]`) is still available per shot, but
  nothing is masked by default: Playwright paints masked elements magenta,
  which is right for visual-regression tests and wrong for documentation.
- Browser storage is reset before every shot to what it was right after login.
  The client persists UI choices per user (the line editor's card/table
  toggle, column layouts), so without this a shot's result depended on which
  shots ran before it.
- Page banners listed in `config.json` `hide` (the cold-chain breach band the
  e2e data raises on every screen) are hidden. A shot's own `hide: [...]`
  adds to that list; `noHide: true` drops the config's list.
- `clearOverlays` dismisses the unexpected-error modal and the "A new version is
  available" stale-bundle modal, both of which appear unprompted on the demos.

## Troubleshooting

**`Login did not complete: <message>`**
The server rejected the credentials, and `<message>` is its own wording (e.g.
"Invalid credentials"). Fix `OMS_USERNAME` / `OMS_PASSWORD`.

**`Bounced back to the login page at .../resolve-store`**
Login was skipped or silently failed. This should no longer happen - if it does,
run with `--headed` and watch whether the form is filled in.

**`Neither a login form nor a signed-in view appeared`**
The server did not render within 30s. Check it is up and `OMS_URL` is right.

**`Store "STR-..." is not available to this user`**
Run `yarn stores` to see the codes this account can actually open, and fix the
`store:` field on the shot.

**`This shot needs the "central" server but config.json has no centralUrl`**
Shots under `/manage/*`, `/programs/*` and `/replenishment/purchase-order` carry
`server: central`. Set `centralUrl` in `config.json`.

**`All N matching shots are unavailable: ... pending review`**
The shots exist but the importer left `clip:` or `annotate:` as `TODO`. Fill
those in, or pick a different filter. `yarn shot-list` lists what is pending.

## Known gaps

- **The `toast` selector is unverified.** No toast container exists in the DOM
  until one fires and none could be triggered during the walk. `src/regions.js`
  carries a candidate list; confirm it against a real toast and prune.
- **Non-English in-place writing is refused.** Translated docs pages reuse the
  English image files, so writing a French capture over one would break the
  English page. Non-English runs go to `--out-dir` until the docs adopt
  per-language image paths.

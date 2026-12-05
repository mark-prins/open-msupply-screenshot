# Authoring brief: turn shot stubs into working recipes

You are writing screenshot recipes for the Open mSupply documentation. The docs
currently show the old (MUI) web client. Each recipe must reproduce the same
*documentation intent* in the new (Solid) client: same screen, same state, same
crop, same callouts. It does not have to be pixel-identical; the new UI looks
different.

## Inputs, per shot

`work/<batch>/<id>.md` – the importer stub, the catalogue entry, the docs text
around each place the image is used (the `>>` line is the image), and the
absolute path of the old image. **Look at the old image** (Read it) and read the
docs text before writing anything.

## Reference

- `README.md` in this repo: step vocabulary, regions, annotation types, rules.
- `shots/_schema.yaml`: every shot field.
- `shots/distribution.yaml`, `shots/dispensary.yaml`: verified examples.
- `src/regions.js`: region selectors. `src/steps.js`: what each step does.
- `~/GitHub/open-msupply-internal/frontend/e2e/TESTIDS.md`: every `data-testid`
  in the new client, with what it is. Grep it; it is large.
- `~/GitHub/open-msupply-internal/frontend/src/`: the new client's source, when
  TESTIDS.md is not enough.

## The server

A local hermetic e2e stack (throwaway sqlite database, restored from the e2e
reference datafile) is already running. Use these env vars on every command:

```bash
export OMS_URL=http://localhost:3142 OMS_USERNAME=Admin OMS_PASSWORD=pass
```

Use store `GRY` (Gryffindor District Store) unless a shot needs another one
(`yarn stores` lists them). Data names look like test data
(`E2E Facility Customer`, `Zz E2E Items …`); that is expected for now – do not
try to fix it. The cold-chain breach banner is hidden automatically.

Records to open: narrow the list with `filter:` and then `openFirstRow: true`
(see README "Opening the right record"). Use `openRow` only for tables with no
URL filter.

| Record | Filter | What it is |
|---|---|---|
| Outbound with lines | `filter: {theirReference: {equalTo: docs-lines}}` | New, customer Gryffindor Dispensary, 4 allocated lines (030062, 030453, 088882 near expiry, 038510) + 1 placeholder (037020 Paracetamol, 50, Unallocated). |
| Picked outbound | `filter: {theirReference: {equalTo: docs-picked}}` | Picked, 2 lines. |
| After master list | `filter: {theirReference: {equalTo: docs-master-list}}` | New, one zero-quantity placeholder per District Store item. |
| Empty outbound | `filter: {invoiceNumber: {equalTo: 51}}` | New, no lines. For the Add Item editor on an empty shipment. |
| Shipped outbound | `filter: {invoiceNumber: {equalTo: 55}}` | Shipped, 4 lines. |

The `docs-…` records come from `tools/seed-docs.mjs`. Item states useful for
the line editor, already in the e2e data at GRY: `ZZ_ALLOC_VAC` (VVM stages,
3 doses/unit), `ZZ_ALLOC_MIX` (expired, near-expiry, on-hold, pack sizes 1/5/10),
`ZZ_ALLOC_PACK` (pack sizes 4/3/10), `850804` (pack sizes 1 and 12).

**Never press Enter inside a dialog's field** (`press: Enter` after a
`fill`): in line editors Enter submits the dialog and saves. Use `blur: true`
or Tab instead. This saved a line to a shared record once.

**Never save changes to these records** (other shots depend on them): open
editors and dialogs, capture, and leave them unsaved. If a shot genuinely
needs a record in another state (Picked, on hold, foreign currency…), say so
in `notes` with exactly what it needs and mark it `failed` – do not create it
through the UI. Those needs go into `tools/seed-docs.mjs` next.

## Vocabulary added since the first round

- `filter: {<field>: {equalTo: …}}` – shot field; narrows the list via its URL state.
- `openRow: '<selector>'` – shot field or step; for tables with no URL filter.
- `selectRows: {count, where: '<row selector>'}` – tick only matching rows.
- `blur: true` – step; removes focus rings.
- `hide: '<selector>'` – step or shot field; hide anything else in the way.
- `pad: {top, right, bottom, left}` – per side, missing sides are 0.
- `clip: ['<sel>', '<sel>']` – crop to the union of several elements.
- Browser storage resets before every shot, so view toggles (card/table) start
  from the client default each time; set them explicitly in steps if needed.
- `scale: 2` – shot field; only for a deliberately zoomed-in shot of a small
  control. The default (1) is the size it is in the app, which is how big it
  looks in the docs. Compare with the old image's width before using it.
- Annotation anchors (`to`, `around`, `at`) accept Playwright selectors such
  as `:text-is()`.

To inspect the live DOM while working out selectors, you may write a throwaway
Playwright script under `work/<batch>/scratch/` that logs in the same way
`src/session.js` does and prints `[data-testid]` attributes. Do not modify
anything under `src/`.

## Loop, per shot (at most 3 capture attempts)

1. Write the recipe into **your own** file `work/<batch>/authored-<agent>.yaml`
   (`shots:` list; keep `id` and `file` from the stub; set `store: GRY`;
   drop the `'#'` key). Only you write this file.
2. Capture it:
   ```bash
   node src/index.js --file work/<batch>/authored-<agent>.yaml --only <id> --lang en --out-dir work/<batch>/out
   ```
3. Read `work/<batch>/out/en/<id>.png` and compare it with the old image and the
   docs text. Does it show the state the docs describe? Is the crop right? Do
   the callouts point at the equivalent controls?
4. Fix and repeat, or stop.

Then write `work/<batch>/results/<id>.json`:

```json
{"status": "ok|partial|failed", "attempts": 2, "minutes": 4, "notes": "one or two sentences: what differs from the old image, what a human should check, or why it failed"}
```

- `ok` – a reviewer would accept it as the replacement.
- `partial` – captured, but something is off (data, missing feature, crop).
- `failed` – no usable capture. Say what blocked it.

## Rules

- Selectors: `data-testid` or structure. Never UI label text (the same recipe
  replays in fr/es/pt). Matching on record *data* (a customer name, an item
  code, an invoice number) is allowed.
- Prefer `openFirstRow` or a data-anchored row click over hard-coded record
  ids; ids are generated at seed time.
- Wait for content, not containers (see README).
- If the feature in the old image does not exist in the new client, say so in
  `notes` and mark `failed`; do not fake it.
- Do not delete records. Creating a record is allowed only when the shot is of
  the creation flow; note it, because it changes list order for other shots.
  Prefer cancelling a dialog over confirming it.
- Do not edit the stubs, the docs repo, `src/`, or other agents' files.

## Report back

A short table: id, status, attempts, one-line note. Then a list of tool or
vocabulary gaps you hit (a step you wished existed, a region selector that was
wrong) – those are the most useful output of this prototype.

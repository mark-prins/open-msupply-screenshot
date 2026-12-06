# Batch notes: stocktakes

Read `tools/author/BRIEF.md` first. These notes add to it and win where they
differ. The brief's records table is for outbound shipments; use the one below.

## Server and version

A fresh docs stack started by `tools/local-stack.sh` (e2e datafile +
`tools/overlay.json`, then `tools/seed-docs.mjs`):

```
export OMS_URL=http://localhost:3143 OMS_USERNAME=Admin OMS_PASSWORD=pass
```

Not :3142 (the older stack, without these records). It runs the monorepo's
**develop** frontend, newer than the demo server. The docs text and old images
describe the previous client, so expect renamed buttons and removed controls
(for example the `Group by item` switch): describe them in `notes` (they feed a
docs-text PR), do not fake them.

## Store

`GRY` unless a shot needs another. Route `inventory/stocktakes`.

The **Initial stocktake** button only shows in a store with no stocktakes at
all. GRY has some, so use `store: SLY` (Slytherin Health Centre, no
stocktakes) for that shot. Never create a stocktake at SLY.

## Records to open

Narrow the list with `filter:` and then `openFirstRow: true`. Check which list
filter fields the stocktake list's URL state supports (the GraphQL filter has
`description`, `comment`, `stocktakeNumber`, `status`); if `description` is not
one of them, filter by `stocktakeNumber` and say so in `notes`, or use
`openRow` on the description cell.

| Record | Description | What it is |
|---|---|---|
| Finalised | `Annual stocktake` | Finalised, 2 lines (050457, two batches), comment "Whole store, counted by two staff". For the list. |
| Working | `Monthly pharmacy count` | New, 10 lines from stock: 030453 (2 batches), 030062, 088882, 850804 (pack sizes 1 and 12), 050457 batch `e2e-volume` (has a location), and `ZZ_ALLOC_VAC` batches `e2e-sa-vac-s1`, `-s2`, `-novvm` (vaccine, VVM, doses). 030453 `e2e-030453-a`, 030062 and `e2e-sa-vac-s1` are counted (counted = snapshot); the others are uncounted placeholders. For the line editor, reasons, vaccine columns, VVM, filters, bulk actions, placeholders, print. |
| Blank | `Spot check` | New, no lines, comment "Items added one at a time". For Add item and the new-item editor. |
| e2e | (none), comment "e2e seed stocktake" | New, empty, from the e2e setup. Ignore it, but it shows in the list. |

Inventory adjustment reasons come from the overlay: positive `Found during
count`, `Receipt not recorded`; negative `Damaged`, `Expired`, `Lost or stolen`;
closed vial wastage `Vial broken`, `VVM stage 3 or 4`. GRY has
`manage_vvm_status_for_stock` and `manage_vaccines_in_doses` on.

Items with stock at GRY but not in `Monthly pharmacy count`, for "add item
with batches": `038510`, `042744`, `201116`. An item with no stock at GRY, for
"add item with no batches": search the item list for one with no stock (check
with the stock view, do not guess).

## Never save

Same rule as the brief: open dialogs and editors, type values, capture, leave
them unsaved. Do not press Enter inside a dialog field (it saves). For the
reasons-error shots, the error appears on Save: if reaching it needs a save
that actually succeeds, mark the shot `failed` and say what it needs. A save
the server refuses is fine.

The creation flow (New stocktake window) may be opened and filled in, but
cancel it: do not create stocktakes. A shot of a created stocktake uses the
seeded ones.

Bulk actions (Change location, Reduce to 0, Delete): select lines, open the
window or confirmation, capture, cancel.

## Output

Recipes in `work/stocktake/authored-<letter>.yaml`, captures in
`work/stocktake/out`, results in `work/stocktake/results/<id>.json`.

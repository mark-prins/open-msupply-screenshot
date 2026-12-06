# Batch notes: stock view and locations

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
(for example a `Group by item` switch): describe them in `notes` (they feed a
docs-text PR), do not fake them.

## Store and routes

`GRY`. Stock list `inventory/stock`, stock line detail `inventory/stock/<id>`
(open it from the list, do not hard-code ids: they are generated at seed time),
locations `inventory/locations`. Check which filter fields each list's URL
state supports before relying on `filter:`; otherwise search in the list's own
search field, or use `openRow` on a cell holding the batch.

## Records

GRY's stock list still holds a lot of e2e test stock (items named `Zz E2E …`,
UUID-named items, 23 one-pack `e2e-paging-NNN` batches of 050457). For list
shots, pick a sort, filter or search that shows mostly realistic rows (real
item names such as Amoxicillin, Ibuprofen, Diazepam, DPT Vaccine), and say in
`notes` what you chose.

| Record | Find it by | What it is |
|---|---|---|
| Stock line with history | batch `SLB2611`, pack size 100 | 038423 Salbutamol scored 2mg tabs, 50 packs of 100 in `A-03` (Aisle A, shelf 3), expiry ~20 months away, manufacture date set. Created by an inventory adjustment, then moved from A-01 to A-03 and repriced (Log tab), then 10 packs repacked into packs of 10 in `DISP` (Repack list, Ledger tab). For details, log, ledger, repack list and repack view. |
| Its repacked line | batch `SLB2611`, pack size 10 | The repack's output: 100 packs of 10 in `DISP`. |
| Vaccine line | batch `DPT2604` | 07_9898 DPT Vaccine (3 doses per unit), 40 packs of 10 in `COOL-01` (Cool room), item variant `DPT 10-dose vial`, VVM status Stage 2 with a history of Stage 1 then Stage 2 (comment "Monitor darkened after the fridge alarm on Tuesday"). For the VVM History tab, the add-status window, doses. |
| Lines with no repacks | e.g. 030453 batch `e2e-030453-a` (79 packs), 088882 `e2e-ob-fefo-early` | For "no repacks yet" and the new-repack form. |

Item variants (from the overlay) exist only for DPT Vaccine: `DPT 10-dose
vial` (Cereus Laboratories, VVM14) and `DPT 20-dose vial` (Aspen Medical
Devices, VVM7). Inventory adjustment reasons: positive `Found during count`,
`Receipt not recorded`; negative `Damaged`, `Expired`, `Lost or stolen`. VVM
statuses are `Stage 1` to `Stage 4`. GRY has `manage_vvm_status_for_stock` and
`manage_vaccines_in_doses` on.

Locations at GRY (renamed by the seed): `A-01` to `E-05` (Aisle A–E, shelf
1–5), `COLD-01` Cold room, `COOL-01` Cool room (type Cool Room), `QUAR`
Quarantine, `DMG` Damaged stock and `RECALL` Recalled stock (all three on
hold), `BULK-01` Bulk store (120 m³), `RECV` Receiving bay, `DISP` Dispatch
bay, `OVF` Overflow, `VAC-A`/`VAC-B` Vaccine store A/B, `RM-01`/`RM-02` Store
room 1/2, `ANNEX`, and `FRIDGE-1/2/3` fridge compartments. Most aisle
locations hold no stock, so one can be selected for the delete confirmation.

## Never save

Same rule as the brief: open windows and editors, type values, capture, leave
them unsaved. In particular:

- Stock line details: edit fields if the shot needs it, never press Save.
- New stock line, Adjust, Repack, Add status entry (VVM), New location: open,
  fill in, capture, Cancel. Never press OK/Save, never press Enter in a field.
- Delete location: select, open the confirmation, capture, cancel.

If a shot needs a record in a state the table above does not give, mark it
`failed` with exactly what it needs.

## Output

Recipes in `work/<batch>/authored-<letter>.yaml`, captures in
`work/<batch>/out`, results in `work/<batch>/results/<id>.json`, where
`<batch>` is `stock-view` or `locations` as given in your task.

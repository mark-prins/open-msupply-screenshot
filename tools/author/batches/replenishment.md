# Batch notes: replenishment (internal orders, purchase orders, supplier returns, R&R forms, suppliers, remote authorisation)

Read `tools/author/BRIEF.md` first. These notes add to it and win where they
differ. The brief's records table is for outbound shipments; use the one below.
Inbound shipments are already done (`shots/inbound-shipment.yaml`); do not
redo them.

## Server and version

A fresh docs stack started by `tools/local-stack.sh` (e2e datafile +
`tools/overlay.json`, then `tools/seed-docs.mjs`):

```
export OMS_URL=http://localhost:3143 OMS_USERNAME=Admin OMS_PASSWORD=pass
```

Not :3142. It runs the monorepo's **develop** frontend, newer than the demo
server, and it is a **central server**. The docs text and old images describe
the previous client, so expect renamed buttons and removed or moved controls:
describe them in `notes` (they feed a docs-text PR), do not fake them.

Each section of the new client has a `ui-migration-report.md` next to its code
(`frontend/src/sections/<section>/ui-migration-report.md`) that lists what
changed from the old client. Worth a skim before you start.

## Store and routes

`GRY` (Gryffindor District Store) unless a row below says otherwise. Routes:
internal orders `replenishment/internal-order`, purchase orders
`replenishment/purchase-order`, supplier returns `replenishment/supplier-return`,
R&R forms `replenishment/r-and-r-forms`, suppliers `replenishment/suppliers`.
Client source: `frontend/src/sections/internal-orders`, `purchase-orders`,
`supplier-returns`, `rnr-forms`, `names` (suppliers). Check which filter fields
each list's URL state supports before relying on `filter:`. Open records from
the list (filter by reference, then `openFirstRow: true`); do not hard-code ids
or numbers.

## Records

Suppliers of GRY: `Banner Pharmacaps Ltd` (external), and the stores `General
Warehouse` and `Ravenclaw District Store`. Others are test names: keep them out
of view where you can.

### Internal orders (`theirReference`)

| Record | Reference | What it is |
|---|---|---|
| Draft | `docs-io-draft` | Draft, to General Warehouse, min 0 / max 3 months of stock, comment "Monthly order". 7 lines: Amoxicillin 250mg tabs 2000, Ibuprofen 200mg 1500, Captopril 25mg 800, Benzylpenicillin injection 120, Salbutamol 2mg 1000, Diazepam injection 60 (line comment), Paracetamol left at its suggested quantity. Use for the detail view, add/edit item, the line editor and its charts, min/max MOS, print. |
| Sent | `docs-io-sent` | Sent to General Warehouse, 4 vaccine lines (DPT, BCG, MR vaccine, MR diluent). |
| Ancillary | `docs-io-ancillary` | Draft, to General Warehouse, DPT vaccine 500 and MR vaccine 200. Both items have ancillary items (auto-disable syringe, safety box) that are not on the order, so the ancillary banner shows. |
| Program order | (none) | #8, Sent to Ravenclaw District Store, District Store program, 21 lines. |

Store `FEAT` (Feature Test Store) has "internal orders need supplier
authorisation" on, so its internal order list has the approval column; it has
`docs-io-linked` (Sent) and `docs-io-open` (Sent). Nothing has an approval
status of Pending or Approved: that comes from mSupply's remote authorisation
and is not seeded. A shot that needs a pending/approved/denied order is
`failed`, with what it needs; still work out the recipe (route, selectors,
crop) against what is there, so only the data is missing.

### Purchase orders (`reference`)

| Record | Reference | What it is |
|---|---|---|
| New | `docs-po-new` | New, Banner Pharmacaps, comment "Annual tender: essential medicines", 4 lines (Amoxicillin, Ibuprofen, Salbutamol, Diazepam). Use for adding/editing/deleting lines and the start of the status sequence. |
| Confirmed | `docs-po-confirmed` | Confirmed, 3 vaccine lines, with a document `proforma-invoice-Q1.pdf` (Documents tab). |
| Sent, part delivered | `docs-po-delivered` | Sent, AUD currency, 2 lines, two inbound shipments made from it (one received). Goods received tab. |
| Sent | `docs-po-open` | Sent, Captopril, nothing delivered. |

### Supplier returns (`theirReference`)

| Record | Reference | What it is |
|---|---|---|
| New | `docs-sr-new` | New, to Banner Pharmacaps, 2 lines: Benzylpenicillin BPN2311-A 2 packs (Damaged in transit, note), Cloxacillin CLX2402-A 1 pack (Wrong item supplied). Use for the detail view, status sequence, add/edit lines. |
| Picked | `docs-sr-picked` | Picked, Captopril CPT2406 1 pack. |
| Shipped | `docs-sr-shipped` | Shipped, Benzylpenicillin BPN2311 1 pack. |

Also in the list: #4, a shipped e2e return (reference
`e2eitemsledgerreturn`); filter it out of list shots where you can. For the add-item flow
on a new return, items with several batches at GRY: Benzylpenicillin 047288
(BPN2311, BPN2311-A), Captopril 031661 (CPT2406, three lines), Cloxacillin
042304. Return reasons: Damaged in transit, Expired on arrival, Wrong item
supplied, Over-supplied.

### R&R forms

GRY is in the District Store program (schedule "sched", monthly periods p1 to
p6 in 2025). One Draft form exists for p1, supplier Ravenclaw District Store.
Creating a new one would take p2: open the New window, fill it, capture,
Cancel.

### Remote authorisation

Store `GEN` (General Warehouse) has customer-requisition authorisation on;
`docs-io-sent` from GRY arrived there as a customer requisition. As for
internal orders, no record has a Pending/Approved status: mark shots that need
one `failed` with what they need, after working out the recipe.

### Store preferences

`po-store-pref`: the store editor under Manage > Facilities (`manage/stores` or
similar; check the source). Open GRY's editor, capture, Cancel.

## Never save

Same rule as the brief: open windows and editors, type values, capture, leave
them unsaved. In particular:

- New internal order, purchase order, supplier return or R&R form, add item,
  line editors, change supplier, upload lines, add document: open, fill in,
  capture, Cancel. Never press OK/Save/Confirm/Create, never press Enter in a
  field, never change a status (the status confirmation window is fine to
  open and capture, then Cancel).
- Delete a record or lines: select, open the confirmation, capture, Cancel.
- Export and download template: capture the button or menu, do not depend on
  a download. Upload: open the window, do not upload a file.
- Do not change a store preference.

If a shot needs a record in a state the tables above do not give, mark it
`failed` with exactly what it needs.

## Output

Recipes in `work/replenishment/authored-<letter>.yaml`, captures in
`work/replenishment/out`, results in `work/replenishment/results/<id>.json`.

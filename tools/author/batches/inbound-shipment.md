# Batch notes: inbound shipments

Read `tools/author/BRIEF.md` first. These notes add to it and win where they
differ. The brief's records table is for outbound shipments; use the one below.

## Server and version

The local e2e stack runs the Open mSupply monorepo's **develop** frontend
(v3.5.0-develop), newer than the demo server. That is deliberate: the docs are
moving to this version. The docs text and old images describe the previous
client, so expect renamed buttons and removed controls: describe them in
`notes` (they feed a docs-text PR), do not fake them.

## Store

`GRY` unless a shot needs another. Route `replenishment/inbound-shipment`.

## Records to open

Narrow the list with `filter:` and then `openFirstRow: true`.

| Record | Filter | What it is |
|---|---|---|
| With lines | `filter: {theirReference: {equalTo: docs-in-lines}}` | New, supplier Banner Pharmacaps Ltd (external), 3 lines: 031661 Captopril (CPT2406, pack 100 ×10), 047288 Benzyl penicillin (BPN2311, pack 10 ×20), 042304 Cloxacillin (CLX2402, pack 10 ×5), with cost and sell prices. Banner: "created manually, delivery status not automatically updated". |
| Empty | `filter: {theirReference: {equalTo: docs-in-empty}}` | New, same supplier, no lines. For Add item on a fresh shipment. |
| Delivered | `filter: {theirReference: {equalTo: docs-in-delivered}}` | Delivered, 2 lines. |
| Received | `filter: {theirReference: {equalTo: docs-in-received}}` | Received, 3 lines. |
| Verified | `filter: {theirReference: {equalTo: docs-in-verified}}` | Verified, 2 lines. |
| Master list | `filter: {theirReference: {equalTo: docs-in-master-list}}` | New, one zero-pack line per District Store item, as after Add from master list. |
| Foreign currency | `store: FEAT`, `filter: {theirReference: {equalTo: docs-in-foreign-currency}}` | New at FEAT, from Zz Storeless Supplier, AUD 0.7783, 2 lines. |
| Transfer, delivered | `filter: {theirReference: {equalTo: docs-in-transfer-delivered}}` | An automatic (transfer) inbound from General Warehouse, moved to Delivered. |
| Transfer from a store | `filter: {invoiceNumber: {equalTo: 1}}` | Shipped, from General Warehouse (a store), 4 lines: an automatic (transfer) inbound shipment, for the "automatic" banner shots. Also #2 and #3 (General Warehouse) and #7 (Gryffindor Dispensary). |

The `docs-in-*` records come from `tools/seed-docs.mjs` and only use items no
other recipe shows, because receiving adds stock.

Other fixtures in the e2e data (see `~/GitHub/open-msupply-internal/server/data/e2e/README.md`):

- **External inbound / purchase orders:** `EPOA` "E2E PO Authorisation Store"
  has purchase orders (e.g. `e2e_po_barred_guard` #9001) and the facility
  suppliers `Zz E2E PO Supplier` and `Zz E2E PO Supplier Aud` (AUD 0.7783).
  `EINB` "E2E Inbound Prefs Store" carries the external-inbound preferences
  (line authorisation, limited status options, the batch-and-expiry prompt);
  it is a FEAT clone. Check what a store offers before choosing.
- **Foreign currency:** `FEAT` is the foreign-currency store and is joined to
  the external supplier `Zz Storeless Supplier`.
- **Donors:** `allow_tracking_of_stock_by_donor` is on globally; supplier
  `DonorSupplierUno` exists.
- **Line editor stock states at GRY:** `ZZ_ALLOC_VAC` (VVM, doses),
  `850804` (pack sizes 1 and 12). GRY has `manage_vvm_status_for_stock` and
  `manage_vaccines_in_doses` on.

## Never save

Same rule as the brief: open dialogs and editors, capture, leave them unsaved.
Do not press Enter inside a dialog field (line editors treat it as Save). A
shot of the result of a save (a created shipment, an uploaded document, a
completed return) is `failed`, with the seed record that would make it
possible. Do not upload files.

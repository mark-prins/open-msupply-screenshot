# Batch notes: shots unblocked by the overlay and new seeds

Read `tools/author/BRIEF.md` and the batch notes for your shots' section
(`inbound-shipment.md` or `prescription.md`) first. These notes add to them and
win where they differ.

## Server

A fresh docs stack started by `tools/local-stack.sh` (e2e datafile +
`tools/overlay.json`, then `tools/seed-docs.mjs`):

```
export OMS_URL=http://localhost:3143 OMS_USERNAME=Admin OMS_PASSWORD=pass
```

Not :3142 (that is the older stack, without these records).

## New records

| Record | Where | Filter | What it is |
|---|---|---|---|
| PO, delivered | GRY, Replenishment > Purchase orders | reference `docs-po-delivered` | Sent PO to Banner Pharmacaps Ltd, 047288 ×400 and 042304 ×200 units, comment "Quarterly antibiotics order" |
| PO, open | GRY | reference `docs-po-open` | Sent PO, Captopril 031661 ×2000 units, nothing delivered: the one to pick in "New shipment > From purchase order" |
| PO inbound, first | GRY inbound | `theirReference: docs-in-po-first` | External inbound made from docs-po-delivered, Received (20 + 10 packs) |
| PO inbound | GRY inbound | `theirReference: docs-in-po` | External inbound from docs-po-delivered, New (15 + 5 packs): Financial, Costs and Delivery status tabs (previous deliveries are non-zero) |
| Document | GRY inbound | `theirReference: docs-in-documents` | New, 1 line, one uploaded file `delivery-note-BP-20431.pdf` |
| Transfer, received | GRY inbound | `theirReference: docs-in-transfer-received` | Transfer from General Warehouse at Received |
| Internal order, linked | FEAT, Replenishment > Internal orders | `theirReference: docs-io-linked` | Sent to General Warehouse, 3 lines |
| Internal order, open | FEAT | `theirReference: docs-io-open` | Sent to General Warehouse, 2 lines, not linked to any shipment |
| Linked inbound | FEAT inbound | `theirReference: docs-in-linked` | New manual inbound from General Warehouse linked to docs-io-linked (FEAT has manual linking on; GRY does not) |
| Insurance | global | - | Providers National Health Insurance and Island Mutual. Lena Fischer (DOCS-PAT-03) has two policies (20 % and 50 %), Tomasi Fifita (DOCS-PAT-04) one (25 %) |
| Rx with policy | GRY | `docs-rx-verified` | Verified, policy National Health Insurance 25 % applied |
| Rx for payment | GRY | `docs-rx-picked` | Picked, Lena Fischer: Confirm Verified opens the payment window (providers exist, total > 0). Never confirm in that window |
| Rx directions | GRY | `docs-rx-lines` | Lines 030453 and 030062 now carry directions (notes) |
| Throwaway Rx | GRY | `docs-rx-delete-1`, `docs-rx-delete-2` (New, no lines), `docs-rx-delete-line` (2 lines) | For the delete-result shots only. These recipes MAY delete: select the throwaway record(s) or line, delete, confirm, capture the toast. Nothing else may be deleted |
| FX outbound | FEAT outbound | `theirReference: docs-foreign-currency` | New, to E2E Facility Customer (not a store), currency AUD 0.7783, 2 allocated lines |

A delete recipe uses up its record. Before re-trying one, rerun the seed
(`OMS_URL=http://localhost:3143 OMS_USERNAME=Admin OMS_PASSWORD=pass node tools/seed-docs.mjs`):
it recreates only what is missing.

## Output

Write your recipes to `work/<batch>/authored-Z<letter>.yaml` (the Z makes
them win over earlier attempts when merged) and results to
`work/<batch>/results/<id>.json` as the brief says, replacing the earlier
failed result.

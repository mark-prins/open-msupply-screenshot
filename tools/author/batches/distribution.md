# Batch notes: distribution (customers, customer requisitions, customer returns)

Read `tools/author/BRIEF.md` first. These notes add to it and win where they
differ. The brief's records table is for outbound shipments; use the one below.

## Server and version

A fresh docs stack started by `tools/local-stack.sh` (e2e datafile +
`tools/overlay.json`, then `tools/seed-docs.mjs`):

```
export OMS_URL=http://localhost:3143 OMS_USERNAME=Admin OMS_PASSWORD=pass
```

It runs the monorepo's **develop** frontend, newer than the demo server, and it
is a **central server**. The docs text and old images describe the previous
client, so expect renamed buttons and removed or moved controls: describe them
in `notes` (they feed a docs-text PR), do not fake them.

## Store and routes

`GRY`. Customers `distribution/customers`, customer requisitions
`distribution/customer-requisition`, customer returns
`distribution/customer-return`. Find the rest (detail routes, tabs, URL state,
filter fields) from the client source under `frontend/src/sections/`
(look for customers / names, requisitions or customer-requisition, returns or
customer-return). Check which filter fields each list's URL state supports
before relying on `filter:`. Open records from the list (filter by reference,
then `openFirstRow: true`); do not hard-code ids or numbers.

## Records

Customers of GRY: the stores `Slytherin Health Centre`, `Hufflepuff Health
Centre`, `Ravenclaw District Store`, `General Warehouse`, `Gryffindor
Dispensary`, `Hogwarts Dispensary`, and the clinics `St Luke's Mission
Clinic` and `Riverside Community Clinic` (not stores). The rest are test names
(`E2E Facility Customer`, `E2E On-Hold Customer` (on hold), `Feature Test
Store`, `Zz E2E Paging Facility NN`): keep them out of view where you can.

### Customer requisitions (`theirReference`)

| Record | Reference | What it is |
|---|---|---|
| From a store | `docs-req-sly` | New, from Slytherin Health Centre (sent from that store, so it is not manual). 6 lines, nothing supplied yet: Amoxicillin 250mg tabs 500, Ibuprofen 200mg 300, Diazepam Injection 40, Amoxicillin suspension 60, Salbutamol 2mg 1000, and Sodium Chloride 0.9% 1000 ml 24, which GRY has **no stock** of. Use for the detail view, Supply requested, the line editor and its store stats. |
| Supplied and shipped | `docs-req-sly-supplied` | New, from Slytherin. 3 lines (Captopril, Benzyl penicillin, Cloxacillin), all supplied; an outbound shipment was created from it (in Related documents), then Captopril's supply was raised from 300 to 400, so 100 remain to supply. Use for remaining quantity, related documents and Create shipment. |
| Manual | `docs-req-manual` | New, manual, from St Luke's Mission Clinic. 5 lines with the customer's figures entered (stock on hand, AMC, incoming, outgoing, losses, additions, expiring, days out of stock). Use for the Customer tab stats and the manual line editor. |
| Finalised | `docs-req-finalised` | Finalised, manual, from Riverside Community Clinic, 2 lines. |

Also in the list: two older store requisitions (Hufflepuff, General
Warehouse; references "From request requisition N") and one finalised e2e
record from E2E Facility Customer.

### Customer returns (`theirReference`)

| Record | Reference | What it is |
|---|---|---|
| Manual, New | `docs-ret-manual` | From St Luke's Mission Clinic, 3 lines: Amoxicillin 250mg tabs batches AMX2405 (2 packs of 100, Damaged in transit, note) and AMX2411 (1 pack, Over-supplied), Ibuprofen 200mg IBU2402 (3 packs, Wrong item supplied). Two batches of one item, for Group by item. Use for the detail view, manual status sequence, add/edit/delete lines. |
| Manual, Received | `docs-ret-received` | From Riverside Community Clinic, 2 lines. |
| Manual, Verified | `docs-ret-verified` | From St Luke's, 1 line. |
| Automatic, Shipped | `docs-ret-sly-shipped` | Shipped by Slytherin Health Centre (a supplier return there), so GRY shows the automatic banner. Bandage BND2406, 20 rolls. |
| Automatic, Received | `docs-ret-sly-received` | As above, then received at GRY. 10 rolls. |

The list also has received and verified test returns from E2E Facility
Customer and E2E On-Hold Customer (references `E2E-CRN-…`) and #53 from
Feature Test Store; filter by customer or status to keep them out of a list
shot. Return reasons: Damaged in transit, Expired on arrival, Wrong item
supplied, Over-supplied.

## Never save

Same rule as the brief: open windows and editors, type values, capture, leave
them unsaved. In particular:

- New requisition, New return, add item, line editors, Supply requested,
  Create shipment, Create internal order: open, fill in, capture, Cancel.
  Never press OK/Save/Confirm, never press Enter in a field, never change a
  status.
- Delete a requisition, a return or return lines: select, open the
  confirmation, capture, Cancel. A shot of the result of a delete (a
  "deleted" toast) is `failed`, with what it would need.
- The customer return line editor's `Customer reference` field saves the
  return's reference as you type: never type in it (the recipes find the
  returns by that reference).
- Export: capture the button, do not depend on a download.

If a shot needs a record in a state the tables above do not give, mark it
`failed` with exactly what it needs.

## Output

Recipes in `work/distribution/authored-<letter>.yaml`, captures in
`work/distribution/out`, results in `work/distribution/results/<id>.json`.

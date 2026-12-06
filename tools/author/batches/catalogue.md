# Batch notes: catalogue (items, master lists, assets)

Read `tools/author/BRIEF.md` first. These notes add to it and win where they
differ. The brief's records table is for outbound shipments; use the one below.

## Server and version

A fresh docs stack started by `tools/local-stack.sh` (e2e datafile +
`tools/overlay.json`, then `tools/seed-docs.mjs`):

```
export OMS_URL=http://localhost:3143 OMS_USERNAME=Admin OMS_PASSWORD=pass
```

Not :3142 (the older stack, without these records). It runs the monorepo's
**develop** frontend, newer than the demo server, and it is a **central
server**, so the Variants tab, Ancillary supplies, asset catalogue delete and
log reasons are all available. The docs text and old images describe the
previous client, so expect renamed buttons and removed or moved controls:
describe them in `notes` (they feed a docs-text PR), do not fake them.

## Store and routes

`GRY`. Items `catalogue/items`, item detail `catalogue/items/<id>` (open it
from the list, do not hard-code ids), master lists `catalogue/master-lists`,
asset catalogue `catalogue/assets`. Find the rest (item detail tabs, log
reasons) from the client source: `frontend/src/sections/items`,
`frontend/src/sections/master-lists`, `frontend/src/sections/asset-catalogue`.
The items list has a code-or-name text filter (`filter-input-codeOrName`);
check which filter fields each list's URL state supports before relying on
`filter:`.

## Records

The items list, sorted by name, shows mostly realistic items on page 1
(Acetylsalicylic Acid, Amoxicillin, Bandage, … Vitamin A) and then `Zz E2E …`
test items. Keep list shots to the realistic part.

| Record | Find it by | What it is |
|---|---|---|
| Plain item | code `088882` Ibuprofen 200mg tablets | Stock at GRY and a ledger with shipments and adjustments (the docs caption names it for the Ledger shot). Use it for General, Store, Master lists and Ledger tabs. |
| Vaccine with variants and ancillary supplies | code `07_9898` DPT Vaccine | Variants `DPT 10-dose vial` (Cereus Laboratories, VVM14, Cool Room, packaging Vial 1 / Box 10 / Carton 500) and `DPT 20-dose vial` (Aspen Medical Devices, VVM7, packaging Vial 1 / Box 20). Ancillary items: `Syringe, auto-disable 0.5ml` (SYR-AD05) at 1 : 1.1 and `Syringe safety box 5 litre` (SAFE-BOX5) at 100 : 1. Use for the Variants tab, edit/delete variant, Ancillary list. |
| Vaccine with a bundle | code `MR-VAC10` Measles Rubella Vaccine | Variant `MR 10-dose vial` (Cereus) bundled with `MR diluent 5ml` (item MR-DIL05) at ratio 1. Ancillary: syringe 1 : 1.1. Use for "variant with bundled item", remove bundled item and its confirmation, and the add-bundled-item flow (choose an item such as DPT Vaccine or the diluent, pick a variant, enter a ratio, then Cancel). |
| Variant that is part of a bundle | code `MR-DIL05` Measles Rubella Diluent 5ml | Its variant `MR diluent 5ml` is bundled into the MR vaccine, so its `Add bundled item` is disabled and it lists what it is bundled with. |
| Item with no ancillary items | e.g. `030453` Amoxicillin 250mg tabs | For the empty Ancillary tab and the add window (open, choose `Syringe safety box 5 litre`, enter a ratio, Cancel). |
| Vaccine with an unbundled diluent | code `BCG-VAC20` BCG Vaccine | Variant `BCG 20-dose ampoule`, not bundled. Use for the add-bundled-item flow: choose `Sterile diluent for BCG vaccine 1ml` (BCG-DIL01, variant `BCG diluent 1ml`), enter a ratio, Cancel. |
| Master lists | `District Store` (45 lines, joined to GRY), `Immunisation supplies` (IMM: the syringe, the safety box and the BCG diluent, joined to GRY), `Health Centre`, `Customer Hospital Master List`, … | Some e2e test lists are also present (`Zz E2E …`); keep them out of view where you can (sort, filter). |
| Asset catalogue | 255 WHO PQS items (Dulas, Haier, B Medical, …) | Realistic. Filter by category, type, code, manufacturer. |
| Asset log reasons | 12 reasons (Awaiting installation, Lack of power, Needs servicing, Door seal damaged, …) | Realistic. |

## Never save

Same rule as the brief: open windows and editors, type values, capture, leave
them unsaved. In particular:

- Add/Edit variant, Add ancillary item, Bundle with, Create log reason:
  open, fill in, capture, Cancel. Never press OK/Save, never press Enter in a
  field.
- Delete variant, remove bundled item, delete ancillary item, delete asset
  catalogue items, delete log reason: open the confirmation, capture, Cancel.
- Import assets: open the import window, capture, close it. Do not upload a
  file. Export: capture the button, do not depend on a download.

If a shot needs a record in a state the table above does not give, mark it
`failed` with exactly what it needs.

## Output

Recipes in `work/catalogue/authored-<letter>.yaml`, captures in
`work/catalogue/out`, results in `work/catalogue/results/<id>.json`.

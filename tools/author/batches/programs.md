# Batch notes: programs (patient programs, encounters, vaccination card, immunisations, program requisitions, indicators)

Read `tools/author/BRIEF.md` first. These notes add to it and win where they
differ.

## Server and version

The docs stack from `tools/local-stack.sh`:

```
export OMS_URL=http://localhost:3143 OMS_USERNAME=Admin OMS_PASSWORD=pass
```

It runs the monorepo's **develop** frontend (newer than the demo server) and
is a **central server**. The docs text and old images describe the previous
client: describe renamed, moved or missing controls in `notes` (they feed a
docs-text PR), do not fake them.

The records below come from the programs section of `tools/seed-docs.mjs`,
and the display names from patches in `tools/overlay.json`. Nothing else in
the e2e data is docs-friendly: keep `E2E …` rows out of view where you can.

## Bundles

`work/programs/<id>.md`. Bundles whose stub says `route: TODO` / `region:
TODO` were written by hand (no stub in the manifest): work those out. Some
images are mSupply desktop screenshots (store preferences, user permissions,
the vaccine module setting): if the bundle's old image is the desktop app,
write `capture: manual` with a note, no recipe.

## Stores

| Store | Code | Use for |
|---|---|---|
| Riverside Clinic | `ENC` | Patient programs: patient list, patient detail, programs, encounters. A dispensary with the program module on. |
| Hillside Health Centre | `EVAX` | Vaccination card (patient Vaccinations tab, immunisation encounter). Dispensary, program and vaccine modules on. |
| Feature Test Store | `FEAT` | Program internal orders (requisitions to a supplier) and indicators. |
| Gryffindor District Store | `GRY` | Program internal order #8, and the customer (response) requisition #1. Program module **off** for patients. |

`store:` takes the code. Patients route: `dispensary/patients`; encounters
`dispensary/encounter`; immunisation programs `programs/immunisations`.

## Records

### Patients at ENC

| Code | Name | What |
|---|---|---|
| DOCS-PAT-05 | Grace Mwangi | Enrolled in HIV Care (HIV-0142) and Family Planning (FP-0388). HIV Visit encounters: one Visited 28 days ago (program events: Pending VL Results; Counselling done; Missed appointment / LTFU scheduled), one Pending in 28 days. Two contact traces (Peter Mwangi, linked; Ruth Achieng, not linked). |
| DOCS-PAT-06 | Samuel Banda | Enrolled in HIV Care (HIV-0057); one Visited HIV Visit 10 days ago (VL Results). |
| DOCS-PAT-07 | Aroha Ngata | Not enrolled: use for the add-program / enrolment form flow (open, fill, Cancel). |
| DOCS-PAT-08 | Peter Mwangi | Grace's contact. |

The patient list also shows other patients (patients are central): open a
patient by data, e.g. a row whose code cell is `DOCS-PAT-05`, or the list's
search field. The Program enrolments column shows the enrolment *document
type* (e.g. `E2EEncHivEnrolment (HIV-0142)`), which can't be renamed: say so
in notes.

The encounter list at ENC shows exactly three encounters (Grace twice, Samuel
once), Program column "HIV Care", encounter "HIV Visit".

**Contact tracing:** the new client has no contact-tracing tab or modal
(`PatientDetailView.tsx`: "NOT built here: the Contact-tracing tab"). The
contact-tracing shots are `failed` with that note, after checking the source
yourself.

### Vaccination card at EVAX

Patient DOCS-PAT-09 Amara Diallo (about 100 days old), enrolled in Routine
Immunisation (EPI-2025-0311), Pending Immunisation Visit today. Card: BCG
given at another facility (Central District Hospital), DPT 1 given here from
batch DPT2611 by Fatima Bello (made a prescription), DPT 2 not given (Out of
stock), DPT 3 / MR 1 / MR 2 due. DOCS-PAT-10 Noah Tuilagi (about 50 days),
enrolled, nothing recorded (BCG late, DPT 1 pending).

For "record a dose" shots, open the dose editor on Amara's DPT 3 or on Noah,
fill it, capture, **Cancel**. Never save a vaccination (that changes the card
and stock for every later shot).

### Immunisation programs (central)

Programs › Immunisations: open **Routine Immunisation** (search "Routine Imm" – "E2E EPI Routine" also matches "Routine").
It has courses BCG (1 dose), DPT (3 doses), Measles Rubella (2 doses). The
other programs (`E2E Immunisation NN`) are fillers with no courses. Add or edit
course windows: open, fill, capture, Cancel. Never delete a course; open the
delete confirmation, capture, Cancel.

### Program requisitions and indicators

- Programs in the data: District Store, Health Centre (and "All items:
  General Warehouse"), schedule with monthly periods p1 to p6.
- FEAT: program internal orders #5 (District Store p1) and #6 (Health Centre
  p1), both Sent to General Warehouse. GRY: #8 (District Store p5), Sent to
  Ravenclaw District Store. GRY: customer requisition #1 (District Store p1,
  from Hufflepuff Health Centre, New). FEAT: customer requisition
  `E2E-REQ-UNREASONED` (Health Centre, New).
- New program order: the New order window at FEAT, Program tab: fill it,
  capture, Cancel. p1 is taken.
- Indicators: District Store (REGIMEN: "Regimen name", "Patients on
  first-line regimen"; REGIMEN2: "Patients on second-line regimen") and
  Health Centre ("Number of people treated"). The Indicators tab shows only on
  a non-emergency program order whose other party is a store: #5, #6 (Sent,
  read-only) or #8. Editing an indicator value: open the editor, capture,
  Cancel.
- Opening orders by number: the internal order list's URL filter (check which
  fields it supports, e.g. `requisitionNumber`).

## Never save

Same rule as the brief: open windows and editors, fill, capture, Cancel. No
saved enrolments, encounters, vaccinations, courses, orders or indicator
values; no deletes; no status changes. Opening a patient or encounter is
fine.

## Output

Recipes in `work/programs/authored-<letter>.yaml`, captures in
`work/programs/out`, results in `work/programs/results/<id>.json`.

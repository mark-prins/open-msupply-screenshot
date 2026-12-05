# Batch notes: dispensary prescriptions

Read `tools/author/BRIEF.md` first. These notes add to it and win where they
differ. The brief's records table is for outbound shipments; use the one below.

## Docs location

The catalogue predates a docs move: these images now live in
`content/docs/dispensary/dispensing/images/` and are used by
`content/docs/dispensary/dispensing/index.md`, not `prescriptions/` (which now
documents prescription requests). Read the dispensing page for the docs text.
The assembled recipes carry the corrected `file:` paths.

## Server and version

The local e2e stack runs the Open mSupply monorepo's **develop** frontend
(v3.5.0-develop), newer than the demo server. That is deliberate: the docs
are moving to this version. Things that differ from the demo:

- **Patient search was redesigned** (#631). Choosing or creating a patient is
  a two-step flow: the search dialog `patient-search-dialog` with separate
  fields `patient-search-first-name`, `patient-search-last-name`,
  `patient-search-date-of-birth`, `patient-search-code`, then the create form
  `create-patient-modal` (opened by `create-patient-button` or
  `nothing-here-create-button`). The demo's single `patient-search-input` and
  `input-firstName` no longer exist. See the "Patient search and create form"
  section of `~/GitHub/open-msupply-internal/frontend/e2e/TESTIDS.md`.
- A prescription's detail screen is titled **Dispensing**, and
  `dispensary/prescription` redirects to `dispensary/dispensing`; `filter:` still
  works across the redirect. Prescriptions in the nav is now prescription requests.

## Store

`GRY` is a dispensary-mode store. Use `store: GRY`.

## Records to open

Narrow the list with `filter:` and then `openFirstRow: true`.

| Record | Filter (route `dispensary/prescription`) | What it is |
|---|---|---|
| Prescription with lines | `filter: {theirReference: {equalTo: docs-rx-lines}}` | **Picked** (adding lines moves a prescription to Picked on the server, so one with lines is never New). Patient Maria Santos, clinician Amy Aaronson; lines 030062 Acetylsalicylic Acid ×10, 030453 Amoxicillin ×21, 088882 Ibuprofen ×12. |
| New, empty | `filter: {theirReference: {equalTo: docs-rx-empty}}` | New, patient James Okoro, no clinician, no lines. For Add item on a fresh prescription, and for choosing a clinician. |
| Picked | `filter: {theirReference: {equalTo: docs-rx-picked}}` | Picked, patient Lena Fischer (a child, born 2019), clinician Dana Devi, 2 lines. |
| Verified | `filter: {theirReference: {equalTo: docs-rx-verified}}` | Verified, patient Tomasi Fifita, clinician Ben Bourne, 2 lines. |
| Patient changed | `filter: {theirReference: {equalTo: docs-rx-patient-changed}}` | New, patient Lena Fischer: the result of changing docs-rx-empty's patient. |
| Clinician changed | `filter: {theirReference: {equalTo: docs-rx-clinician-changed}}` | Picked, Maria Santos with clinician Dana Devi: the result of changing docs-rx-lines' clinician. |
| Cancelled | `filter: {theirReference: {equalTo: docs-rx-cancelled}}` | Cancelled, patient James Okoro, clinician Obi Okafor, 1 line. |

Header pickers (patient, clinician) save as soon as a value is chosen, so a
"result of choosing" shot opens a record that already holds the new value.

Patients seeded at GRY (realistic names; the e2e ones are `E2EFirstNN
E2ELastNN`): `DOCS-PAT-01` Maria Santos (F, 1985), `DOCS-PAT-02` James Okoro
(M, 1972), `DOCS-PAT-03` Lena Fischer (F, 2019), `DOCS-PAT-04` Tomasi Fifita
(M, 1990). Clinicians with realistic names: Amy Aaronson, Ben Bourne, Dana
Devi, Max Mason, Mo Mason, Obi Okafor. For a patient search that finds
something, search "Santos" or "Fis"; for no match, a surname like "Zylber".

Line-editor stock states at GRY (also in the outbound notes): `ZZ_ALLOC_VAC`
(VVM stages, 3 doses/unit), `ZZ_ALLOC_MIX` (expired, near-expiry, on-hold
batches, pack sizes 1/5/10), `ZZ_ALLOC_PACK` (pack sizes 4/3/10), `850804`
(pack sizes 1 and 12), `201116` (one expired and one in-date batch), `037020`
Paracetamol (only batch on hold).

## Ports

Bundles with an "Existing recipe" section are shots already verified against
the demo server, in `shots/dispensary.yaml`. Port them: keep what still works
(crop, annotations), switch to `store: GRY`, the seeded records and the new
patient search, and say in `notes` what changed. Do not edit
`shots/dispensary.yaml`.

## Never save

Same rule as the brief: open dialogs and editors, capture, leave them unsaved.
Shots of the result of a save or a delete (a deleted prescription gone from
the list, a created patient, a cancelled prescription) are `failed` with the
seed record that would make them possible.

Insurance shots need insurance providers configured; the `tab-insurance` tab
only appears when they are. Check before spending time on them.

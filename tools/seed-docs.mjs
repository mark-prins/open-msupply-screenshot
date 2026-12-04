#!/usr/bin/env node
/**
 * Seed the documents the docs screenshots need, on top of the e2e reference
 * data ("seed nouns, create verbs": the e2e datafile holds items, stores and
 * stock; this creates the records a screenshot shows).
 *
 *   OMS_URL=http://localhost:3142 OMS_USERNAME=Admin OMS_PASSWORD=pass node tools/seed-docs.mjs
 *
 * Idempotent: every record carries a `docs-…` reference and is skipped if one
 * with that reference already exists, so it is safe to run before every shoot.
 * Only ever run it against a throwaway server (the hermetic e2e stack) - it
 * reserves stock.
 *
 * Recipes find these records by their reference, not their number:
 *   filter: {theirReference: {equalTo: docs-lines}}
 *   openFirstRow: true
 *
 * Outbound shipments (docs-lines, docs-picked, docs-master-list), patients
 * DOCS-PAT-01..04 and prescriptions (docs-rx-lines, -empty, -picked, -verified).
 */

const BASE = process.env.OMS_URL;
const USER = process.env.OMS_USERNAME;
const PASS = process.env.OMS_PASSWORD;
if (!BASE || !USER || !PASS) throw new Error('Set OMS_URL, OMS_USERNAME and OMS_PASSWORD');
const STORE_CODE = process.env.OMS_STORE ?? 'GRY';

/** What to create. Item codes and batches are from the e2e reference data at GRY. */
const OUTBOUND = [
  {
    ref: 'docs-lines',
    customer: 'Gryffindor Dispensary',
    comment: 'Monthly supply',
    lines: [
      { item: '030453', batch: 'e2e-030453-a', packs: 20 },
      { item: '088882', batch: 'e2e-ob-fefo-early', packs: 30 },
      { item: '030062', batch: 'e2e-030062-a', packs: 10 },
      { item: '038510', batch: 'e2e-038510-a', packs: 5 },
    ],
    // Paracetamol's only batch at GRY is on hold, so a placeholder is the
    // honest state for it: requested, nothing allocatable.
    placeholders: [{ item: '037020', quantity: 50 }],
  },
  {
    // Status-crumb shots at a middle stage.
    ref: 'docs-picked',
    customer: 'Gryffindor Dispensary',
    lines: [
      { item: '030453', batch: 'e2e-030453-b', packs: 15 },
      { item: '042744', batch: 'e2e-042744-a', packs: 8 },
    ],
    status: 'PICKED',
  },
  {
    // The shipment as it looks after "Add from master list": one zero-quantity
    // placeholder line per item on the list.
    ref: 'docs-master-list',
    customer: 'Gryffindor Dispensary',
    masterList: 'District Store',
  },
];

let token = null;
async function gql(query, variables = {}) {
  const res = await fetch(`${BASE}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (body.errors) throw new Error(body.errors.map((e) => e.message).join('; '));
  return body.data;
}
const ok = (r, typename, what) => {
  if (r.__typename !== typename) throw new Error(`${what}: ${r.__typename} ${r.error?.description ?? ''}`);
};

const auth = await gql(
  `query($u: String!, $p: String!) { authToken(username: $u, password: $p) { ... on AuthToken { token } ... on AuthTokenError { error { description } } } }`,
  { u: USER, p: PASS }
);
token = auth.authToken.token;
if (!token) throw new Error(`login failed: ${auth.authToken.error?.description}`);

const storeId = (
  await gql(`query($c: String!) { stores(filter: { code: { equalTo: $c } }) { ... on StoreConnector { nodes { id } } } }`, {
    c: STORE_CODE,
  })
).stores.nodes[0]?.id;
if (!storeId) throw new Error(`no store ${STORE_CODE}`);

const stock = (
  await gql(
    `query($s: String!) { stockLines(storeId: $s, filter: { hasPacksInStore: true }, page: { first: 1000 }) {
       ... on StockLineConnector { nodes { id batch item { id code } } } } }`,
    { s: storeId }
  )
).stockLines.nodes;
const items = new Map(stock.map((l) => [l.item.code, l.item.id]));
const stockLine = (code, batch) => {
  const l = stock.find((s) => s.item.code === code && s.batch === batch);
  if (!l) throw new Error(`no stock line ${code} / ${batch} at ${STORE_CODE}`);
  return l.id;
};

for (const doc of OUTBOUND) {
  const existing = await gql(
    `query($s: String!, $r: String!) { invoices(storeId: $s, filter: { type: { equalTo: OUTBOUND_SHIPMENT }, theirReference: { equalTo: $r } }) {
       ... on InvoiceConnector { nodes { id invoiceNumber } } } }`,
    { s: storeId, r: doc.ref }
  );
  const found = existing.invoices.nodes[0];
  if (found) {
    console.log(`skip  ${doc.ref}: outbound #${found.invoiceNumber} exists`);
    continue;
  }

  const names = await gql(
    `query($s: String!, $n: String!) { names(storeId: $s, filter: { isCustomer: true, name: { equalTo: $n } }) {
       ... on NameConnector { nodes { id } } } }`,
    { s: storeId, n: doc.customer }
  );
  const otherPartyId = names.names.nodes[0]?.id;
  if (!otherPartyId) throw new Error(`no customer "${doc.customer}"`);

  const id = crypto.randomUUID();
  const created = await gql(
    `mutation($s: String!, $i: InsertOutboundShipmentInput!) { insertOutboundShipment(storeId: $s, input: $i) {
       __typename ... on InvoiceNode { invoiceNumber } ... on InsertOutboundShipmentError { error { description } } } }`,
    { s: storeId, i: { id, otherPartyId, theirReference: doc.ref, comment: doc.comment } }
  );
  ok(created.insertOutboundShipment, 'InvoiceNode', `create ${doc.ref}`);

  for (const line of doc.lines ?? []) {
    const r = await gql(
      `mutation($s: String!, $i: InsertOutboundShipmentLineInput!) { insertOutboundShipmentLine(storeId: $s, input: $i) {
         __typename ... on InsertOutboundShipmentLineError { error { description } } } }`,
      { s: storeId, i: { id: crypto.randomUUID(), invoiceId: id, stockLineId: stockLine(line.item, line.batch), numberOfPacks: line.packs } }
    );
    ok(r.insertOutboundShipmentLine, 'InvoiceLineNode', `line ${line.item}`);
  }
  for (const ph of doc.placeholders ?? []) {
    const itemId = items.get(ph.item);
    if (!itemId) throw new Error(`no item ${ph.item} with stock at ${STORE_CODE}`);
    const r = await gql(
      `mutation($s: String!, $i: InsertOutboundShipmentUnallocatedLineInput!) { insertOutboundShipmentUnallocatedLine(storeId: $s, input: $i) {
         __typename ... on InsertOutboundShipmentUnallocatedLineError { error { description } } } }`,
      { s: storeId, i: { id: crypto.randomUUID(), invoiceId: id, itemId, quantity: ph.quantity } }
    );
    ok(r.insertOutboundShipmentUnallocatedLine, 'InvoiceLineNode', `placeholder ${ph.item}`);
  }
  if (doc.masterList) {
    const lists = await gql(
      `query($s: String!, $n: String!) { masterLists(storeId: $s, filter: { name: { equalTo: $n }, existsForStoreId: { equalTo: $s } }) {
         ... on MasterListConnector { nodes { id } } } }`,
      { s: storeId, n: doc.masterList }
    );
    const masterListId = lists.masterLists.nodes[0]?.id;
    if (!masterListId) throw new Error(`no master list "${doc.masterList}" at ${STORE_CODE}`);
    const r = await gql(
      `mutation($s: String!, $i: AddToShipmentFromMasterListInput!) { addToOutboundShipmentFromMasterList(storeId: $s, input: $i) {
         __typename ... on AddToOutboundShipmentFromMasterListError { error { description } } } }`,
      { s: storeId, i: { shipmentId: id, masterListId } }
    );
    ok(r.addToOutboundShipmentFromMasterList, 'InvoiceLineConnector', `master list ${doc.masterList}`);
  }
  if (doc.status) {
    const r = await gql(
      `mutation($s: String!, $i: UpdateOutboundShipmentInput!) { updateOutboundShipment(storeId: $s, input: $i) {
         __typename ... on UpdateOutboundShipmentError { error { description } } } }`,
      { s: storeId, i: { id, status: doc.status } }
    );
    ok(r.updateOutboundShipment, 'InvoiceNode', `status ${doc.status}`);
  }
  console.log(`made  ${doc.ref}: outbound #${created.insertOutboundShipment.invoiceNumber} (${doc.lines?.length ?? 0} lines, ${doc.placeholders?.length ?? 0} placeholders${doc.masterList ? `, master list ${doc.masterList}` : ''}${doc.status ? `, ${doc.status}` : ''})`);
}

// ---------------------------------------------------------------------------
// Dispensary: patients with realistic names (the e2e ones are E2EFirstNN
// E2ELastNN) and prescriptions in each status. GRY is a dispensary-mode store.

const PATIENTS = [
  { code: 'DOCS-PAT-01', firstName: 'Maria', lastName: 'Santos', gender: 'FEMALE', dateOfBirth: '1985-03-14', phone: '021 555 0142' },
  { code: 'DOCS-PAT-02', firstName: 'James', lastName: 'Okoro', gender: 'MALE', dateOfBirth: '1972-11-02' },
  { code: 'DOCS-PAT-03', firstName: 'Lena', lastName: 'Fischer', gender: 'FEMALE', dateOfBirth: '2019-06-21' },
  { code: 'DOCS-PAT-04', firstName: 'Tomasi', lastName: 'Fifita', gender: 'MALE', dateOfBirth: '1990-01-30' },
];

/** Clinician names are from the e2e reference data. */
const PRESCRIPTIONS = [
  {
    // Adding lines moves a prescription to Picked on the server, so a
    // prescription with lines is never New; docs-rx-empty is the New one.
    ref: 'docs-rx-lines',
    patient: 'DOCS-PAT-01',
    clinician: 'Amy Aaronson',
    lines: [
      { item: '030453', batch: 'e2e-030453-a', packs: 21 },
      { item: '088882', batch: 'e2e-ob-fefo-late', packs: 12 },
      { item: '030062', batch: 'e2e-030062-a', packs: 10 },
    ],
  },
  // Just created: no clinician, no lines.
  { ref: 'docs-rx-empty', patient: 'DOCS-PAT-02' },
  {
    ref: 'docs-rx-picked',
    patient: 'DOCS-PAT-03',
    clinician: 'Dana Devi',
    lines: [
      { item: '050457', batch: 'e2e-050457-a', packs: 1 },
      { item: '088882', batch: 'e2e-ob-fefo-late', packs: 6 },
    ],
    status: 'PICKED',
  },
  {
    ref: 'docs-rx-verified',
    patient: 'DOCS-PAT-04',
    clinician: 'Ben Bourne',
    lines: [
      { item: '030453', batch: 'e2e-030453-b', packs: 14 },
      { item: '042744', batch: 'e2e-042744-a', packs: 2 },
    ],
    status: 'VERIFIED',
  },
  // "After choosing" states: header pickers save as soon as a value is chosen,
  // so the result of a change-patient / change-clinician step needs its own
  // record that already holds the new value.
  { ref: 'docs-rx-patient-changed', patient: 'DOCS-PAT-03' },
  {
    ref: 'docs-rx-clinician-changed',
    patient: 'DOCS-PAT-01',
    clinician: 'Dana Devi',
    lines: [{ item: '030062', batch: 'e2e-030062-a', packs: 10 }],
  },
  {
    ref: 'docs-rx-cancelled',
    patient: 'DOCS-PAT-02',
    clinician: 'Obi Okafor',
    lines: [{ item: '088882', batch: 'e2e-ob-fefo-late', packs: 4 }],
    status: ['VERIFIED', 'CANCELLED'],
  },
];

const fail = (r, what) => {
  throw new Error(`${what}: ${JSON.stringify(r)}`);
};

const patientIds = new Map();
for (const p of PATIENTS) {
  const found = await gql(
    `query($s: String!, $c: String!) { patients(storeId: $s, filter: { code: { equalTo: $c } }) {
       ... on PatientConnector { nodes { id } } } }`,
    { s: storeId, c: p.code }
  );
  let id = found.patients.nodes[0]?.id;
  if (id) {
    console.log(`skip  patient ${p.code} exists`);
  } else {
    id = crypto.randomUUID();
    const r = await gql(
      `mutation($s: String!, $i: InsertPatientInput!) { insertPatient(storeId: $s, input: $i) { __typename } }`,
      { s: storeId, i: { id, ...p } }
    );
    if (r.insertPatient.__typename !== 'PatientNode') fail(r, `patient ${p.code}`);
    console.log(`made  patient ${p.code} ${p.firstName} ${p.lastName}`);
  }
  patientIds.set(p.code, id);
}

const clinicians = (
  await gql(`query($s: String!) { clinicians(storeId: $s) { ... on ClinicianConnector { nodes { id firstName lastName } } } }`, {
    s: storeId,
  })
).clinicians.nodes;
const clinicianId = (name) => {
  const c = clinicians.find((x) => `${x.firstName} ${x.lastName}` === name);
  if (!c) throw new Error(`no clinician "${name}" at ${STORE_CODE}`);
  return c.id;
};

for (const rx of PRESCRIPTIONS) {
  const existing = await gql(
    `query($s: String!, $r: String!) { invoices(storeId: $s, filter: { type: { equalTo: PRESCRIPTION }, theirReference: { equalTo: $r } }) {
       ... on InvoiceConnector { nodes { invoiceNumber } } } }`,
    { s: storeId, r: rx.ref }
  );
  if (existing.invoices.nodes[0]) {
    console.log(`skip  ${rx.ref}: prescription #${existing.invoices.nodes[0].invoiceNumber} exists`);
    continue;
  }
  const id = crypto.randomUUID();
  const created = await gql(
    `mutation($s: String!, $i: InsertPrescriptionInput!) { insertPrescription(storeId: $s, input: $i) {
       __typename ... on InvoiceNode { invoiceNumber } } }`,
    {
      s: storeId,
      i: { id, patientId: patientIds.get(rx.patient), theirReference: rx.ref, ...(rx.clinician ? { clinicianId: clinicianId(rx.clinician) } : {}) },
    }
  );
  if (created.insertPrescription.__typename !== 'InvoiceNode') fail(created, `create ${rx.ref}`);
  for (const line of rx.lines ?? []) {
    const r = await gql(
      `mutation($s: String!, $i: InsertPrescriptionLineInput!) { insertPrescriptionLine(storeId: $s, input: $i) { __typename } }`,
      { s: storeId, i: { id: crypto.randomUUID(), invoiceId: id, stockLineId: stockLine(line.item, line.batch), numberOfPacks: line.packs } }
    );
    if (r.insertPrescriptionLine.__typename !== 'InvoiceLineNode') fail(r, `line ${line.item} on ${rx.ref}`);
  }
  // One status, or a sequence to walk through (Cancelled is only reachable from Verified).
  for (const status of [rx.status ?? []].flat()) {
    const r = await gql(
      `mutation($s: String!, $i: UpdatePrescriptionInput!) { updatePrescription(storeId: $s, input: $i) { __typename } }`,
      { s: storeId, i: { id, status } }
    );
    if (r.updatePrescription.__typename !== 'InvoiceNode') fail(r, `status ${status} on ${rx.ref}`);
  }
  console.log(
    `made  ${rx.ref}: prescription #${created.insertPrescription.invoiceNumber} (${rx.lines?.length ?? 0} lines${rx.status ? `, ${[rx.status].flat().join(' > ')}` : ''})`
  );
}

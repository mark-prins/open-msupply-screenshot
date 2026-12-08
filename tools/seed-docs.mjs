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
 * DOCS-PAT-01..04, prescriptions (docs-rx-*) and inbound shipments (docs-in-*).
 * Programs (last section): patients DOCS-PAT-05..08 with enrolments, encounters
 * and contact traces at ENC; vaccine courses and the vaccination card patients
 * DOCS-PAT-09..10 at EVAX. Then central data: the GAPS and supply level store
 * properties with values on GRY and EVAX, demographic growth rates and
 * indicators, and two activities (campaigns).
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
  if (body.errors) throw new Error(body.errors.map((e) => `${e.message}${e.extensions?.details ? ` (${e.extensions.details})` : ""}`).join("; "));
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
      { item: '030453', batch: 'e2e-030453-a', packs: 21, note: 'Take 1 tablet three times a day with food' },
      { item: '088882', batch: 'e2e-ob-fefo-late', packs: 12 },
      { item: '030062', batch: 'e2e-030062-a', packs: 10, note: 'Take 1 tablet at night' },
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
    insurance: 'docs-pol-04-national',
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
  // Throwaway records for the shots of a delete's result: a recipe deletes
  // them, and the next seed run makes them again.
  { ref: 'docs-rx-delete-1', patient: 'DOCS-PAT-02' },
  { ref: 'docs-rx-delete-2', patient: 'DOCS-PAT-04' },
  {
    ref: 'docs-rx-delete-line',
    patient: 'DOCS-PAT-02',
    clinician: 'Amy Aaronson',
    lines: [
      { item: '088882', batch: 'e2e-ob-fefo-late', packs: 5 },
      { item: '030062', batch: 'e2e-030062-a', packs: 4 },
    ],
  },
];

/** Insurance policies (providers come from tools/overlay.json). Ids are fixed, so a rerun skips them.
 * The app shows the number as <family>-<person>, so `person` is only the member suffix. */
const POLICIES = [
  { id: 'docs-pol-03-national', patient: 'DOCS-PAT-03', provider: 'docs_insurance_national', person: '03', family: 'NHI-0457', type: 'PERSONAL', discount: 20 },
  { id: 'docs-pol-03-island', patient: 'DOCS-PAT-03', provider: 'docs_insurance_island', person: '2', family: 'IM-88214', type: 'BUSINESS', discount: 50 },
  { id: 'docs-pol-04-national', patient: 'DOCS-PAT-04', provider: 'docs_insurance_national', person: '01', family: 'NHI-1290', type: 'PERSONAL', discount: 25 },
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

for (const pol of POLICIES) {
  const nameId = patientIds.get(pol.patient);
  const have = await gql(
    `query($s: String!, $n: String!) { insurancePolicies(storeId: $s, nameId: $n) { ... on InsuranceConnector { nodes { id } } } }`,
    { s: storeId, n: nameId }
  );
  if (have.insurancePolicies.nodes.some((n) => n.id === pol.id)) {
    console.log(`skip  policy ${pol.id} exists`);
    continue;
  }
  const r = await gql(
    `mutation($s: String!, $i: InsertInsuranceInput!) { insertInsurance(storeId: $s, input: $i) { __typename } }`,
    {
      s: storeId,
      i: {
        id: pol.id,
        nameId,
        insuranceProviderId: pol.provider,
        policyNumberPerson: pol.person,
        policyNumberFamily: pol.family,
        policyType: pol.type,
        discountPercentage: pol.discount,
        expiryDate: '2028-12-31',
        isActive: true,
      },
    }
  );
  if (r.insertInsurance.__typename !== 'IdResponse' && r.insertInsurance.__typename !== 'InsurancePolicyNode') fail(r, `policy ${pol.id}`);
  console.log(`made  policy ${pol.id} (${pol.patient}, ${pol.discount}%)`);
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
      { s: storeId, i: { id: crypto.randomUUID(), invoiceId: id, stockLineId: stockLine(line.item, line.batch), numberOfPacks: line.packs, note: line.note } }
    );
    if (r.insertPrescriptionLine.__typename !== 'InvoiceLineNode') fail(r, `line ${line.item} on ${rx.ref}`);
  }
  if (rx.insurance) {
    const pol = POLICIES.find((p) => p.id === rx.insurance);
    // The amount is stored, not derived: the payment window works it out from the total.
    const total = (
      await gql(`query($s: String!, $i: String!) { invoice(storeId: $s, id: $i) { ... on InvoiceNode { pricing { totalAfterTax } } } }`, { s: storeId, i: id })
    ).invoice.pricing.totalAfterTax;
    const r = await gql(
      `mutation($s: String!, $i: UpdatePrescriptionInput!) { updatePrescription(storeId: $s, input: $i) { __typename } }`,
      { s: storeId, i: { id, nameInsuranceJoinId: { value: pol.id }, insuranceDiscountPercentage: pol.discount, insuranceDiscountAmount: Math.round(total * pol.discount) / 100 } }
    );
    if (r.updatePrescription.__typename !== 'InvoiceNode') fail(r, `insurance on ${rx.ref}`);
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

// ---------------------------------------------------------------------------
// Inbound shipments from an external supplier, in each status. Received and
// Verified add stock, so these only use items no other recipe shows
// (Captopril, Benzyl penicillin, Cloxacillin): their batch lists elsewhere
// stay as the outbound and dispensing shots expect.

const INBOUND_SUPPLIER = 'Banner Pharmacaps Ltd';
const inLines = (n) =>
  [
    { item: '031661', batch: 'CPT2406', expiryDate: '2028-06-30', packSize: 100, packs: 10, cost: 4.5, sell: 6.0 },
    { item: '047288', batch: 'BPN2311', expiryDate: '2027-11-30', packSize: 10, packs: 20, cost: 12.0, sell: 15.5 },
    { item: '042304', batch: 'CLX2402', expiryDate: '2027-08-31', packSize: 10, packs: 5, cost: 7.8, sell: 9.9 },
  ].slice(0, n);
const INBOUND = [
  { ref: 'docs-in-lines', lines: inLines(3) },
  { ref: 'docs-in-empty' },
  { ref: 'docs-in-delivered', lines: inLines(2), status: 'DELIVERED' },
  { ref: 'docs-in-received', lines: inLines(3), status: ['DELIVERED', 'RECEIVED'] },
  { ref: 'docs-in-verified', lines: inLines(2), status: ['DELIVERED', 'RECEIVED', 'VERIFIED'] },
  // One zero-quantity line per item on the list, as after "Add from master list".
  { ref: 'docs-in-master-list', masterList: 'District Store' },
  // FEAT issues in foreign currency; Zz Storeless Supplier is its external supplier.
  { ref: 'docs-in-foreign-currency', store: 'FEAT', supplier: 'Zz Storeless Supplier', currency: 'AUD', lines: inLines(2) },
  // An automatic (transfer) inbound moved on from Shipped: takes the newest
  // Shipped transfer from this store-supplier other than #1, which recipes use
  // as the Shipped example, and tags it with the reference.
  { ref: 'docs-in-transfer-delivered', transferFrom: 'General Warehouse', status: 'DELIVERED' },
  { ref: 'docs-in-transfer-received', transferFrom: 'General Warehouse', status: ['DELIVERED', 'RECEIVED'] },
  // A shipment with an uploaded document, for the Documents tab.
  { ref: 'docs-in-documents', lines: inLines(1), upload: { name: 'delivery-note-BP-20431.pdf', type: 'application/pdf' } },
];

/** Attach a small generated file to a record, as the Documents tab's upload does. */
async function uploadFile(table, recordId, { name, type }) {
  const pdf = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`;
  const form = new FormData();
  form.append('files', new Blob([pdf], { type }), name);
  const res = await fetch(`${BASE}/sync_files/${table}/${recordId}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  if (!res.ok) throw new Error(`upload ${name}: ${res.status} ${await res.text()}`);
}

const itemIdByCode = new Map();
async function itemId(code, sid = storeId) {
  if (!itemIdByCode.has(code)) {
    const r = await gql(
      `query($s: String!, $c: String!) { items(storeId: $s, filter: { code: { equalTo: $c } }) { ... on ItemConnector { nodes { id } } } }`,
      { s: sid, c: code }
    );
    const id = r.items.nodes[0]?.id;
    if (!id) throw new Error(`no item ${code} visible at ${STORE_CODE}`);
    itemIdByCode.set(code, id);
  }
  return itemIdByCode.get(code);
}

const storeIdFor = async (code) =>
  code
    ? (await gql(`query($c: String!) { stores(filter: { code: { equalTo: $c } }) { ... on StoreConnector { nodes { id } } } }`, { c: code }))
        .stores.nodes[0]?.id
    : storeId;
const supplierIdAt = async (sid, name) => {
  const r = await gql(
    `query($s: String!, $n: String!) { names(storeId: $s, filter: { isSupplier: true, name: { equalTo: $n } }) { ... on NameConnector { nodes { id } } } }`,
    { s: sid, n: name }
  );
  const id = r.names.nodes[0]?.id;
  if (!id) throw new Error(`no supplier "${name}" at ${sid}`);
  return id;
};
const setInbound = async (sid, input, what) => {
  const r = await gql(
    `mutation($s: String!, $i: UpdateInboundShipmentInput!) { updateInboundShipment(storeId: $s, input: $i) { __typename } }`,
    { s: sid, i: input }
  );
  if (r.updateInboundShipment.__typename !== 'InvoiceNode') fail(r, what);
};

for (const doc of INBOUND) {
  const sid = await storeIdFor(doc.store);
  const existing = await gql(
    `query($s: String!, $r: String!) { invoices(storeId: $s, filter: { type: { equalTo: INBOUND_SHIPMENT }, theirReference: { equalTo: $r } }) {
       ... on InvoiceConnector { nodes { invoiceNumber } } } }`,
    { s: sid, r: doc.ref }
  );
  if (existing.invoices.nodes[0]) {
    console.log(`skip  ${doc.ref}: inbound #${existing.invoices.nodes[0].invoiceNumber} exists`);
    continue;
  }

  if (doc.transferFrom) {
    const transfers = await gql(
      `query($s: String!, $n: String!) { invoices(storeId: $s, filter: { type: { equalTo: INBOUND_SHIPMENT }, status: { equalTo: SHIPPED }, otherPartyName: { equalTo: $n } }, sort: { key: invoiceNumber, desc: true }) {
         ... on InvoiceConnector { nodes { id invoiceNumber theirReference } } } }`,
      { s: sid, n: doc.transferFrom }
    );
    const t = transfers.invoices.nodes.find((n) => n.invoiceNumber !== 1 && !n.theirReference?.startsWith('docs-'));
    if (!t) throw new Error(`no Shipped transfer from ${doc.transferFrom} to use for ${doc.ref}`);
    // Some e2e transfers are on hold, which blocks any status change.
    await setInbound(sid, { id: t.id, onHold: false }, `release hold on ${doc.ref}`);
    for (const status of [doc.status ?? []].flat()) await setInbound(sid, { id: t.id, status }, `status ${status} on ${doc.ref}`);
    await setInbound(sid, { id: t.id, theirReference: doc.ref }, `reference on ${doc.ref}`);
    console.log(`made  ${doc.ref}: transfer inbound #${t.invoiceNumber} from ${doc.transferFrom} moved to ${[doc.status].flat().join(' > ')}`);
    continue;
  }

  const id = crypto.randomUUID();
  const created = await gql(
    `mutation($s: String!, $i: InsertInboundShipmentInput!) { insertInboundShipment(storeId: $s, input: $i) {
       __typename ... on InvoiceNode { invoiceNumber } } }`,
    { s: sid, i: { id, otherPartyId: await supplierIdAt(sid, doc.supplier ?? INBOUND_SUPPLIER), theirReference: doc.ref } }
  );
  if (created.insertInboundShipment.__typename !== 'InvoiceNode') fail(created, `create ${doc.ref}`);
  if (doc.currency) {
    const cur = (await gql(`{ currencies { ... on CurrencyConnector { nodes { id code rate } } } }`)).currencies.nodes.find((c) => c.code === doc.currency);
    if (!cur) throw new Error(`no currency ${doc.currency}`);
    await setInbound(sid, { id, currencyId: cur.id, currencyRate: cur.rate }, `currency on ${doc.ref}`);
  }
  if (doc.masterList) {
    const lists = await gql(
      `query($s: String!, $n: String!) { masterLists(storeId: $s, filter: { name: { equalTo: $n }, existsForStoreId: { equalTo: $s } }) {
         ... on MasterListConnector { nodes { id } } } }`,
      { s: sid, n: doc.masterList }
    );
    const masterListId = lists.masterLists.nodes[0]?.id;
    if (!masterListId) throw new Error(`no master list "${doc.masterList}"`);
    const r = await gql(
      `mutation($s: String!, $i: AddToShipmentFromMasterListInput!) { addToInboundShipmentFromMasterList(storeId: $s, input: $i) { __typename } }`,
      { s: sid, i: { shipmentId: id, masterListId } }
    );
    if (r.addToInboundShipmentFromMasterList.__typename !== 'InvoiceLineConnector') fail(r, `master list on ${doc.ref}`);
  }
  for (const l of doc.lines ?? []) {
    const r = await gql(
      `mutation($s: String!, $i: InsertInboundShipmentLineInput!) { insertInboundShipmentLine(storeId: $s, input: $i) { __typename } }`,
      {
        s: sid,
        i: {
          id: crypto.randomUUID(),
          invoiceId: id,
          itemId: await itemId(l.item, sid),
          batch: l.batch,
          expiryDate: l.expiryDate,
          packSize: l.packSize,
          numberOfPacks: l.packs,
          costPricePerPack: l.cost,
          sellPricePerPack: l.sell,
        },
      }
    );
    if (r.insertInboundShipmentLine.__typename !== 'InvoiceLineNode') fail(r, `line ${l.item} on ${doc.ref}`);
  }
  for (const status of [doc.status ?? []].flat()) await setInbound(sid, { id, status }, `status ${status} on ${doc.ref}`);
  if (doc.upload) await uploadFile('invoice', id, doc.upload);
  console.log(
    `made  ${doc.ref}: inbound #${created.insertInboundShipment.invoiceNumber}${doc.store ? ` at ${doc.store}` : ''} (${doc.lines?.length ?? 0} lines${doc.status ? `, ${[doc.status].flat().join(' > ')}` : ''})`
  );
}

// ---------------------------------------------------------------------------
// Purchase orders at GRY and the external inbound shipments made from them.
// docs-po-delivered has two deliveries: docs-in-po-first (received) and
// docs-in-po (New), so the Delivery status tab shows previous deliveries and
// what remains. docs-po-open is Sent with nothing delivered, for the
// "create from purchase order" window.

const PURCHASE_ORDERS = [
  {
    ref: 'docs-po-delivered',
    comment: 'Quarterly antibiotics order',
    currency: 'AUD', // so the Costs tab shows an editable rate and local figures
    lines: [
      { item: '047288', packSize: 10, units: 400, price: 12.0 },
      { item: '042304', packSize: 10, units: 200, price: 7.8 },
    ],
    inbounds: [
      { ref: 'docs-in-po-first', packs: { '047288': 20, '042304': 10 }, status: ['DELIVERED', 'RECEIVED'] },
      { ref: 'docs-in-po', packs: { '047288': 15, '042304': 5 } },
    ],
  },
  { ref: 'docs-po-open', comment: 'Captopril top-up', lines: [{ item: '031661', packSize: 100, units: 2000, price: 4.5 }] },
];

const setPo = async (input, what) => {
  const r = await gql(`mutation($s: String!, $i: UpdatePurchaseOrderInput!) { updatePurchaseOrder(storeId: $s, input: $i) { __typename } }`, {
    s: storeId,
    i: input,
  });
  if (r.updatePurchaseOrder.__typename !== 'IdResponse') fail(r, what);
};
const pos = (
  await gql(`query($s: String!) { purchaseOrders(storeId: $s, page: { first: 500 }) { ... on PurchaseOrderConnector { nodes { id number reference } } } }`, {
    s: storeId,
  })
).purchaseOrders.nodes;
for (const po of PURCHASE_ORDERS) {
  let poId = pos.find((p) => p.reference === po.ref)?.id;
  if (poId) {
    console.log(`skip  ${po.ref}: purchase order exists`);
  } else {
    poId = crypto.randomUUID();
    const r = await gql(`mutation($s: String!, $i: InsertPurchaseOrderInput!) { insertPurchaseOrder(storeId: $s, input: $i) { __typename } }`, {
      s: storeId,
      i: { id: poId, supplierId: await supplierIdAt(storeId, INBOUND_SUPPLIER) },
    });
    if (r.insertPurchaseOrder.__typename !== 'IdResponse') fail(r, `create ${po.ref}`);
    await setPo({ id: poId, reference: po.ref, comment: po.comment }, `reference on ${po.ref}`);
    if (po.currency) {
      const cur = (await gql(`{ currencies { ... on CurrencyConnector { nodes { id code rate } } } }`)).currencies.nodes.find((c) => c.code === po.currency);
      await setPo({ id: poId, currencyId: cur.id, foreignExchangeRate: cur.rate }, `currency on ${po.ref}`);
    }
    for (const l of po.lines) {
      const lr = await gql(
        `mutation($s: String!, $i: InsertPurchaseOrderLineInput!) { insertPurchaseOrderLine(storeId: $s, input: $i) { __typename } }`,
        {
          s: storeId,
          i: {
            id: crypto.randomUUID(),
            purchaseOrderId: poId,
            itemIdOrCode: l.item,
            requestedPackSize: l.packSize,
            requestedNumberOfUnits: l.units,
            pricePerPackBeforeDiscount: l.price,
            pricePerPackAfterDiscount: l.price,
          },
        }
      );
      if (lr.insertPurchaseOrderLine.__typename !== 'IdResponse') fail(lr, `line ${l.item} on ${po.ref}`);
    }
    for (const status of ['CONFIRMED', 'SENT']) await setPo({ id: poId, status }, `status ${status} on ${po.ref}`);
    console.log(`made  ${po.ref}: purchase order, ${po.lines.length} lines, Sent`);
  }

  for (const inb of po.inbounds ?? []) {
    const existing = await gql(
      `query($s: String!, $r: String!) { invoices(storeId: $s, filter: { type: { equalTo: INBOUND_SHIPMENT }, theirReference: { equalTo: $r } }) {
         ... on InvoiceConnector { nodes { invoiceNumber } } } }`,
      { s: storeId, r: inb.ref }
    );
    if (existing.invoices.nodes[0]) {
      console.log(`skip  ${inb.ref}: inbound #${existing.invoices.nodes[0].invoiceNumber} exists`);
      continue;
    }
    const id = crypto.randomUUID();
    const created = await gql(
      `mutation($s: String!, $i: InsertInboundShipmentInput!) { insertInboundShipmentExternal(storeId: $s, input: $i) { __typename ... on InvoiceNode { invoiceNumber } } }`,
      {
        s: storeId,
        i: { id, otherPartyId: await supplierIdAt(storeId, INBOUND_SUPPLIER), theirReference: inb.ref, purchaseOrderId: poId, insertLinesFromPurchaseOrder: true },
      }
    );
    if (created.insertInboundShipmentExternal.__typename !== 'InvoiceNode') fail(created, `create ${inb.ref}`);
    // A shipment made from a purchase order is an "external" inbound shipment,
    // with its own line and status mutations. Lines come from the order; give each this delivery's quantity, a batch and an expiry.
    const lines = (
      await gql(`query($s: String!, $i: String!) { invoice(storeId: $s, id: $i) { ... on InvoiceNode { lines { nodes { id item { code } } } } } }`, {
        s: storeId,
        i: id,
      })
    ).invoice.lines.nodes;
    for (const line of lines) {
      const spec = inLines(3).find((x) => x.item === line.item.code);
      const r = await gql(
        `mutation($s: String!, $i: UpdateInboundShipmentLineInput!) { updateInboundShipmentExternalLine(storeId: $s, input: $i) { __typename } }`,
        {
          s: storeId,
          i: { id: line.id, numberOfPacks: inb.packs[line.item.code] ?? 0, batch: `${spec.batch}-${inb.ref.endsWith("first") ? "A" : "B"}`, expiryDate: { value: spec.expiryDate } },
        }
      );
      if (r.updateInboundShipmentExternalLine.__typename !== 'InvoiceLineNode') fail(r, `line ${line.item.code} on ${inb.ref}`);
    }
    for (const status of [inb.status ?? []].flat()) {
      const r = await gql(
        `mutation($s: String!, $i: UpdateInboundShipmentInput!) { updateInboundShipmentExternal(storeId: $s, input: $i) { __typename } }`,
        { s: storeId, i: { id, status } }
      );
      if (r.updateInboundShipmentExternal.__typename !== 'InvoiceNode') fail(r, `status ${status} on ${inb.ref}`);
    }
    console.log(`made  ${inb.ref}: inbound #${created.insertInboundShipmentExternal.invoiceNumber} from ${po.ref} (${lines.length} lines${inb.status ? `, ${[inb.status].flat().join(' > ')}` : ''})`);
  }
}

// ---------------------------------------------------------------------------
// Internal orders at FEAT, which has "manually link internal order to inbound
// shipment" on (GRY has it off). docs-io-linked is Sent and has an inbound
// shipment linked to it (docs-in-linked); docs-io-open is Sent and unlinked,
// for the link window shown when a shipment is created.

const FEAT_ID = await storeIdFor('FEAT');
const INTERNAL_ORDERS = [
  { ref: 'docs-io-linked', supplier: 'General Warehouse', lines: { '030453': 200, '088882': 100, '030062': 150 }, inbound: 'docs-in-linked' },
  { ref: 'docs-io-open', supplier: 'General Warehouse', lines: { '042744': 80, '050457': 30 } },
];
for (const io of INTERNAL_ORDERS) {
  const found = await gql(
    `query($s: String!, $r: String!) { requisitions(storeId: $s, filter: { type: { equalTo: REQUEST }, theirReference: { equalTo: $r } }) {
       ... on RequisitionConnector { nodes { id requisitionNumber } } } }`,
    { s: FEAT_ID, r: io.ref }
  );
  let reqId = found.requisitions.nodes[0]?.id;
  const supplierId = await supplierIdAt(FEAT_ID, io.supplier);
  if (reqId) {
    console.log(`skip  ${io.ref}: internal order #${found.requisitions.nodes[0].requisitionNumber} exists`);
  } else {
    reqId = crypto.randomUUID();
    const r = await gql(
      `mutation($s: String!, $i: InsertRequestRequisitionInput!) { insertRequestRequisition(storeId: $s, input: $i) { __typename ... on RequisitionNode { requisitionNumber } } }`,
      { s: FEAT_ID, i: { id: reqId, otherPartyId: supplierId, theirReference: io.ref, minMonthsOfStock: 0, maxMonthsOfStock: 3 } }
    );
    if (r.insertRequestRequisition.__typename !== 'RequisitionNode') fail(r, `create ${io.ref}`);
    for (const [code, qty] of Object.entries(io.lines)) {
      const lineId = crypto.randomUUID();
      const lr = await gql(
        `mutation($s: String!, $i: InsertRequestRequisitionLineInput!) { insertRequestRequisitionLine(storeId: $s, input: $i) { __typename } }`,
        { s: FEAT_ID, i: { id: lineId, requisitionId: reqId, itemId: await itemId(code, FEAT_ID) } }
      );
      if (lr.insertRequestRequisitionLine.__typename !== 'RequisitionLineNode') fail(lr, `line ${code} on ${io.ref}`);
      const ur = await gql(
        `mutation($s: String!, $i: UpdateRequestRequisitionLineInput!) { updateRequestRequisitionLine(storeId: $s, input: $i) { __typename } }`,
        { s: FEAT_ID, i: { id: lineId, requestedQuantity: qty } }
      );
      if (ur.updateRequestRequisitionLine.__typename !== 'RequisitionLineNode') fail(ur, `quantity ${code} on ${io.ref}`);
    }
    const sr = await gql(
      `mutation($s: String!, $i: UpdateRequestRequisitionInput!) { updateRequestRequisition(storeId: $s, input: $i) { __typename } }`,
      { s: FEAT_ID, i: { id: reqId, status: 'SENT' } }
    );
    if (sr.updateRequestRequisition.__typename !== 'RequisitionNode') fail(sr, `send ${io.ref}`);
    console.log(`made  ${io.ref}: internal order #${r.insertRequestRequisition.requisitionNumber} at FEAT (${Object.keys(io.lines).length} lines, Sent)`);
  }

  if (io.inbound) {
    const existing = await gql(
      `query($s: String!, $r: String!) { invoices(storeId: $s, filter: { type: { equalTo: INBOUND_SHIPMENT }, theirReference: { equalTo: $r } }) {
         ... on InvoiceConnector { nodes { invoiceNumber } } } }`,
      { s: FEAT_ID, r: io.inbound }
    );
    if (existing.invoices.nodes[0]) {
      console.log(`skip  ${io.inbound}: inbound #${existing.invoices.nodes[0].invoiceNumber} exists`);
    } else {
      const r = await gql(
        `mutation($s: String!, $i: InsertInboundShipmentInput!) { insertInboundShipment(storeId: $s, input: $i) { __typename ... on InvoiceNode { invoiceNumber } } }`,
        { s: FEAT_ID, i: { id: crypto.randomUUID(), otherPartyId: supplierId, theirReference: io.inbound, requisitionId: reqId } }
      );
      if (r.insertInboundShipment.__typename !== 'InvoiceNode') fail(r, `create ${io.inbound}`);
      console.log(`made  ${io.inbound}: inbound #${r.insertInboundShipment.invoiceNumber} at FEAT linked to ${io.ref}`);
    }
  }
}

// ---------------------------------------------------------------------------
// An outbound shipment in a foreign currency: FEAT issues in foreign currency,
// and E2E Facility Customer is joined to FEAT by tools/overlay.json (a
// currency can only be chosen for a customer that is not a store). FEAT has
// no stock of its own, so a verified inbound (docs-feat-stock) supplies it.

const featStock = 'docs-feat-stock';
{
  const have = await gql(
    `query($s: String!, $r: String!) { invoices(storeId: $s, filter: { type: { equalTo: INBOUND_SHIPMENT }, theirReference: { equalTo: $r } }) {
       ... on InvoiceConnector { nodes { id } } } }`,
    { s: FEAT_ID, r: featStock }
  );
  if (have.invoices.nodes[0]) console.log(`skip  ${featStock}: exists`);
  else {
    const id = crypto.randomUUID();
    const r = await gql(`mutation($s: String!, $i: InsertInboundShipmentInput!) { insertInboundShipment(storeId: $s, input: $i) { __typename } }`, {
      s: FEAT_ID,
      i: { id, otherPartyId: await supplierIdAt(FEAT_ID, 'Zz Storeless Supplier'), theirReference: featStock },
    });
    if (r.insertInboundShipment.__typename !== 'InvoiceNode') fail(r, `create ${featStock}`);
    for (const l of inLines(2)) {
      const lr = await gql(`mutation($s: String!, $i: InsertInboundShipmentLineInput!) { insertInboundShipmentLine(storeId: $s, input: $i) { __typename } }`, {
        s: FEAT_ID,
        i: { id: crypto.randomUUID(), invoiceId: id, itemId: await itemId(l.item, FEAT_ID), batch: `${l.batch}-F`, expiryDate: l.expiryDate, packSize: l.packSize, numberOfPacks: l.packs * 4, costPricePerPack: l.cost, sellPricePerPack: l.sell },
      });
      if (lr.insertInboundShipmentLine.__typename !== 'InvoiceLineNode') fail(lr, `line ${l.item} on ${featStock}`);
    }
    for (const status of ['DELIVERED', 'RECEIVED', 'VERIFIED']) await setInbound(FEAT_ID, { id, status }, `status ${status} on ${featStock}`);
    console.log(`made  ${featStock}: verified inbound at FEAT (stock for docs-foreign-currency)`);
  }

  const ref = 'docs-foreign-currency';
  const ob = await gql(
    `query($s: String!, $r: String!) { invoices(storeId: $s, filter: { type: { equalTo: OUTBOUND_SHIPMENT }, theirReference: { equalTo: $r } }) {
       ... on InvoiceConnector { nodes { invoiceNumber } } } }`,
    { s: FEAT_ID, r: ref }
  );
  if (ob.invoices.nodes[0]) console.log(`skip  ${ref}: outbound #${ob.invoices.nodes[0].invoiceNumber} exists`);
  else {
    const customer = (
      await gql(`query($s: String!) { names(storeId: $s, filter: { isCustomer: true, name: { equalTo: "E2E Facility Customer" } }) { ... on NameConnector { nodes { id } } } }`, {
        s: FEAT_ID,
      })
    ).names.nodes[0]?.id;
    if (!customer) throw new Error('E2E Facility Customer is not joined to FEAT: is tools/overlay.json applied?');
    const id = crypto.randomUUID();
    const r = await gql(
      `mutation($s: String!, $i: InsertOutboundShipmentInput!) { insertOutboundShipment(storeId: $s, input: $i) { __typename ... on InvoiceNode { invoiceNumber } } }`,
      { s: FEAT_ID, i: { id, otherPartyId: customer, theirReference: ref } }
    );
    if (r.insertOutboundShipment.__typename !== 'InvoiceNode') fail(r, `create ${ref}`);
    const cur = (await gql(`{ currencies { ... on CurrencyConnector { nodes { id code rate } } } }`)).currencies.nodes.find((c) => c.code === 'AUD');
    const ur = await gql(`mutation($s: String!, $i: UpdateOutboundShipmentInput!) { updateOutboundShipment(storeId: $s, input: $i) { __typename } }`, {
      s: FEAT_ID,
      i: { id, currencyId: cur.id, currencyRate: cur.rate },
    });
    if (ur.updateOutboundShipment.__typename !== 'InvoiceNode') fail(ur, `currency on ${ref}`);
    const featLines = (
      await gql(`query($s: String!) { stockLines(storeId: $s, filter: { hasPacksInStore: true }) { ... on StockLineConnector { nodes { id batch item { code } } } } }`, {
        s: FEAT_ID,
      })
    ).stockLines.nodes.filter((l) => l.batch?.endsWith('-F'));
    for (const [i, sl] of featLines.entries()) {
      const lr = await gql(`mutation($s: String!, $i: InsertOutboundShipmentLineInput!) { insertOutboundShipmentLine(storeId: $s, input: $i) { __typename } }`, {
        s: FEAT_ID,
        i: { id: crypto.randomUUID(), invoiceId: id, stockLineId: sl.id, numberOfPacks: i ? 6 : 3 },
      });
      if (lr.insertOutboundShipmentLine.__typename !== 'InvoiceLineNode') fail(lr, `line ${sl.item.code} on ${ref}`);
    }
    console.log(`made  ${ref}: outbound #${r.insertOutboundShipment.invoiceNumber} at FEAT in AUD (${featLines.length} lines)`);
  }
}

// ---------------------------------------------------------------------------
// Stocktakes at GRY. Found by description (the list shows it). SLY has no
// stocktakes, so it keeps the "Initial stocktake" button for that shot.
// Counted values equal the snapshot, so finalising changes no stock.

const STOCKTAKES = [
  {
    description: 'Annual stocktake',
    comment: 'Whole store, counted by two staff',
    lines: [
      // Lines no other shot shows. Finalising writes each line's batch,
      // expiry and pack size back to its stock line.
      { item: '050457', batch: 'e2e-050457-a', count: true },
      { item: '050457', batch: 'e2e-050457-b', count: true },
    ],
    finalise: true,
  },
  {
    // The working stocktake: some lines counted, the rest still placeholders.
    // Vaccine batches for the doses and VVM shots, 850804 for two pack sizes.
    description: 'Monthly pharmacy count',
    lines: [
      { item: '030453', batch: 'e2e-030453-a', count: true },
      { item: '030453', batch: 'e2e-030453-b' },
      { item: '030062', batch: 'e2e-030062-a', count: true },
      { item: '088882', batch: 'e2e-ob-fefo-late' },
      { item: '850804', batch: 'e2e-ob-lens-p1' },
      { item: '850804', batch: 'e2e-ob-lens-p12' },
      { item: '050457', batch: 'e2e-volume' },
      { item: 'ZZ_ALLOC_VAC', batch: 'e2e-sa-vac-s1', count: true },
      { item: 'ZZ_ALLOC_VAC', batch: 'e2e-sa-vac-s2' },
      { item: 'ZZ_ALLOC_VAC', batch: 'e2e-sa-vac-novvm' },
    ],
  },
  { description: 'Spot check', comment: 'Items added one at a time', blank: true },
];

const stockLineIds = (
  await gql(
    `query($s: String!) { stockLines(storeId: $s, filter: { hasPacksInStore: true }, page: { first: 1000 }) {
       ... on StockLineConnector { nodes { id batch expiryDate packSize costPricePerPack sellPricePerPack location { id } vvmStatus { id } item { code } } } } }`,
    { s: storeId }
  )
).stockLines.nodes;

for (const st of STOCKTAKES) {
  const existing = (
    await gql(
      `query($s: String!, $d: String!) { stocktakes(storeId: $s, filter: { description: { equalTo: $d } }) {
         ... on StocktakeConnector { nodes { stocktakeNumber } } } }`,
      { s: storeId, d: st.description }
    )
  ).stocktakes.nodes[0];
  if (existing) {
    console.log(`skip  ${st.description}: stocktake #${existing.stocktakeNumber} exists`);
    continue;
  }
  const id = crypto.randomUUID();
  const r = await gql(
    `mutation($s: String!, $i: InsertStocktakeInput!) { insertStocktake(storeId: $s, input: $i) {
       __typename ... on StocktakeNode { stocktakeNumber } } }`,
    { s: storeId, i: { id, description: st.description, comment: st.comment, createBlankStocktake: true } }
  );
  if (r.insertStocktake.__typename !== 'StocktakeNode') fail(r, `create ${st.description}`);

  for (const line of st.lines ?? []) {
    const sl = stockLineIds.find((l) => l.item.code === line.item && l.batch === line.batch);
    if (!sl) throw new Error(`no stock line ${line.item} / ${line.batch} at GRY`);
    const lr = await gql(
      `mutation($s: String!, $i: InsertStocktakeLineInput!) { insertStocktakeLine(storeId: $s, input: $i) {
         __typename ... on StocktakeLineNode { id snapshotNumberOfPacks } } }`,
      // Copy batch, expiry, pack size, prices, location and VVM status too: the client shows the stocktake
      // line's own fields, which the server leaves empty for a stock line insert.
      { s: storeId, i: { id: crypto.randomUUID(), stocktakeId: id, stockLineId: sl.id, batch: sl.batch, expiryDate: sl.expiryDate, packSize: sl.packSize,
          costPricePerPack: sl.costPricePerPack, sellPricePerPack: sl.sellPricePerPack,
          ...(sl.location ? { location: { value: sl.location.id } } : {}), ...(sl.vvmStatus ? { vvmStatusId: sl.vvmStatus.id } : {}) } }
    );
    if (lr.insertStocktakeLine.__typename !== 'StocktakeLineNode') fail(lr, `line ${line.item} on ${st.description}`);
    if (line.count) {
      const ur = await gql(
        `mutation($s: String!, $i: UpdateStocktakeLineInput!) { updateStocktakeLine(storeId: $s, input: $i) { __typename } }`,
        { s: storeId, i: { id: lr.insertStocktakeLine.id, countedNumberOfPacks: lr.insertStocktakeLine.snapshotNumberOfPacks } }
      );
      if (ur.updateStocktakeLine.__typename !== 'StocktakeLineNode') fail(ur, `count ${line.item} on ${st.description}`);
    }
  }
  if (st.finalise) {
    const fr = await gql(
      `mutation($s: String!, $i: UpdateStocktakeInput!) { updateStocktake(storeId: $s, input: $i) { __typename } }`,
      { s: storeId, i: { id, status: 'FINALISED' } }
    );
    if (fr.updateStocktake.__typename !== 'StocktakeNode') fail(fr, `finalise ${st.description}`);
  }
  console.log(`made  ${st.description}: stocktake #${r.insertStocktake.stocktakeNumber} (${st.lines?.length ?? 0} lines${st.finalise ? ', finalised' : ''})`);
}

// ---------------------------------------------------------------------------
// Locations and stock lines (Stock view and Locations pages)
// ---------------------------------------------------------------------------

/**
 * The e2e data-setup creates GRY's locations with test names (E2E-LOC-01..25,
 * E2E-SMV-A, ...). Rename them to what a district store would call them, so the
 * locations list and every location column read like a real store. Old code ->
 * new code, name, and optionally on hold / volume. Idempotent: a location whose
 * old code is gone has been renamed already.
 */
const LOCATION_RENAMES = {
  ...Object.fromEntries(
    Array.from({ length: 25 }, (_, i) => {
      const aisle = 'ABCDE'[Math.floor(i / 5)];
      const shelf = (i % 5) + 1;
      return [`E2E-LOC-${String(i + 1).padStart(2, '0')}`, { code: `${aisle}-0${shelf}`, name: `Aisle ${aisle}, shelf ${shelf}` }];
    })
  ),
  'E2E-FRIDGE': { code: 'COLD-01', name: 'Cold room', locationTypeId: '84AA2B7A18694A2AB1E84DCABAD19617' },
  // Location types are the export's Cool Room, Freezer and Secure. DPT Vaccine (DPT2604 below) may only be stored in a Cool Room.
  'E2E-COOL': { code: 'COOL-01', name: 'Cool room', locationTypeId: '84AA2B7A18694A2AB1E84DCABAD19617' },
  'E2E-HELD': { code: 'QUAR', name: 'Quarantine', locationTypeId: '75B9F27365894C098F8A9CEF804D57A5' },
  'E2E-ALLOC-HELD': { code: 'DMG', name: 'Damaged stock' },
  'E2E-SMV-HOLD': { code: 'RECALL', name: 'Recalled stock', locationTypeId: '75B9F27365894C098F8A9CEF804D57A5' },
  'E2E-VOL': { code: 'BULK-01', name: 'Bulk store', volume: 120 },
  'E2E-SMV-A': { code: 'RECV', name: 'Receiving bay' },
  'E2E-SMV-B': { code: 'DISP', name: 'Dispatch bay' },
  'E2E-SMV-C': { code: 'OVF', name: 'Overflow' },
  'E2E-CCS-A': { code: 'VAC-A', name: 'Vaccine store A', locationTypeId: '84AA2B7A18694A2AB1E84DCABAD19617' },
  'E2E-CCS-B': { code: 'VAC-B', name: 'Vaccine store B', locationTypeId: '84AA2B7A18694A2AB1E84DCABAD19617' },
  'E2E-CCE-ROOM-A': { code: 'RM-01', name: 'Store room 1' },
  'E2E-CCE-ROOM-B': { code: 'RM-02', name: 'Store room 2' },
  'E2E-CCE-NOSTATUS': { code: 'ANNEX', name: 'Annex' },
  'E2E-CCS-FRIDGE-1 +5°C': { code: 'FRIDGE-1 +5°C', name: 'Fridge 1 (+5°C)', locationTypeId: '84AA2B7A18694A2AB1E84DCABAD19617' },
  'E2E-CCS-FRIDGE-1 -20°C': { code: 'FRIDGE-1 -20°C', name: 'Fridge 1 freezer (-20°C)', locationTypeId: '549A524888694E3F9D069AB08F29EFB5' },
  'E2E-CCE-CAT-2Z +5°C': { code: 'FRIDGE-2 +5°C', name: 'Fridge 2 (+5°C)', locationTypeId: '84AA2B7A18694A2AB1E84DCABAD19617' },
  'E2E-CCE-CAT-2Z -20°C': { code: 'FRIDGE-2 -20°C', name: 'Fridge 2 freezer (-20°C)', locationTypeId: '549A524888694E3F9D069AB08F29EFB5' },
  'E2E-CCE-CAT-1Z +5°C': { code: 'FRIDGE-3 +5°C', name: 'Fridge 3 (+5°C)', locationTypeId: '84AA2B7A18694A2AB1E84DCABAD19617' },
};

const locations = (
  await gql(
    `query($s: String!) { locations(storeId: $s, page: { first: 500 }) { ... on LocationConnector { nodes { id code name onHold volume locationType { id } } } } }`,
    { s: storeId }
  )
).locations.nodes;
let renamed = 0;
for (const loc of locations) {
  const to = LOCATION_RENAMES[loc.code] ?? Object.values(LOCATION_RENAMES).find((r) => r.code === loc.code && r.locationTypeId && loc.locationType?.id !== r.locationTypeId);
  if (!to) continue;
  const r = await gql(
    `mutation($s: String!, $i: UpdateLocationInput!) { updateLocation(storeId: $s, input: $i) { __typename } }`,
    { s: storeId, i: { id: loc.id, code: to.code, name: to.name, ...(to.volume != null ? { volume: to.volume } : {}), ...(to.locationTypeId ? { locationTypeId: to.locationTypeId } : {}) } }
  );
  ok(r.updateLocation, 'LocationNode', `rename location ${loc.code}`);
  loc.code = to.code;
  renamed++;
}
console.log(renamed ? `made  ${renamed} locations renamed` : 'skip  locations: renamed already');
const locationId = (code) => {
  const l = locations.find((x) => x.code === code);
  if (!l) throw new Error(`no location ${code} at GRY`);
  return l.id;
};

const reasonId = async (type) =>
  (
    await gql(
      `query($t: ReasonOptionNodeType!) { reasonOptions(filter: { type: { equalTo: $t }, isActive: true }) { ... on ReasonOptionConnector { nodes { id reason } } } }`,
      { t: type }
    )
  ).reasonOptions.nodes[0]?.id;

const vvmStatusId = async (description) => {
  const r = await gql(`query($s: String!) { activeVvmStatuses(storeId: $s) { ... on VvmstatusConnector { nodes { id description } } } }`, { s: storeId });
  const id = r.activeVvmStatuses.nodes.find((n) => n.description === description)?.id;
  if (!id) throw new Error(`no VVM status ${description}`);
  return id;
};

const monthsFromNow = (m) => {
  const d = new Date();
  d.setMonth(d.getMonth() + m);
  return d.toISOString().slice(0, 10);
};

/**
 * Stock lines for the stock line detail shots, each with a history to show:
 * - SLB2611: moved and repriced (Log tab), part repacked into packs of 10
 *   (Repack list, Ledger tab).
 * - DPT2604: a vaccine with an item variant and a VVM status change (VVM
 *   History tab, doses).
 * Created with an inventory adjustment, like the "New stock" flow. Idempotent
 * by batch.
 */
const DOCS_STOCK = [
  {
    // Salbutamol: no other recipe uses it. A batch of a stocktake item (030453) added rows to
    // that item's stocktake line editor and shifted the stocktake recipes' row positions.
    item: '038423', batch: 'SLB2611', packSize: 100, packs: 60, expiry: monthsFromNow(20), manufactured: monthsFromNow(-4),
    cost: 4.5, sell: 6.25, location: 'A-01',
    updates: [{ location: { value: locationId('A-03') } }, { costPricePerPack: 4.8, sellPricePerPack: 6.5 }],
    repack: { packs: 10, newPackSize: 10, location: 'DISP' },
  },
  {
    item: '07_9898', batch: 'DPT2604', packSize: 10, packs: 40, expiry: monthsFromNow(14), manufactured: monthsFromNow(-6),
    cost: 12, sell: 12, location: 'COOL-01', vvm: 'Stage 1', itemVariantId: 'docs_variant_dpt_10',
    vvmChanges: [{ status: 'Stage 2', comment: 'Monitor darkened after the fridge alarm on Tuesday' }],
  },
];

const existingStock = (
  await gql(
    `query($s: String!) { stockLines(storeId: $s, page: { first: 1000 }) { ... on StockLineConnector { nodes { batch } } } }`,
    { s: storeId }
  )
).stockLines.nodes.map((n) => n.batch);
const positiveReason = await reasonId('POSITIVE_INVENTORY_ADJUSTMENT');
for (const sl of DOCS_STOCK) {
  if (existingStock.includes(sl.batch)) {
    console.log(`skip  stock line ${sl.item} ${sl.batch}: exists`);
    continue;
  }
  const id = crypto.randomUUID();
  const r = await gql(
    `mutation($s: String!, $i: InsertStockLineInput!) { insertStockLine(storeId: $s, input: $i) { __typename ... on InsertStockLineError { error { description } } } }`,
    {
      s: storeId,
      i: {
        id, itemId: await itemId(sl.item), batch: sl.batch, packSize: sl.packSize, numberOfPacks: sl.packs,
        expiryDate: sl.expiry, manufactureDate: sl.manufactured, costPricePerPack: sl.cost, sellPricePerPack: sl.sell,
        onHold: false, location: { value: locationId(sl.location) }, reasonOptionId: positiveReason,
        ...(sl.vvm ? { vvmStatusId: await vvmStatusId(sl.vvm) } : {}),
        ...(sl.itemVariantId ? { itemVariantId: sl.itemVariantId } : {}),
      },
    }
  );
  ok(r.insertStockLine, 'StockLineNode', `stock line ${sl.batch}`);
  for (const u of sl.updates ?? []) {
    const ur = await gql(
      `mutation($s: String!, $i: UpdateStockLineInput!) { updateStockLine(storeId: $s, input: $i) { __typename ... on UpdateStockLineError { error { description } } } }`,
      { s: storeId, i: { id, ...u } }
    );
    ok(ur.updateStockLine, 'StockLineNode', `update stock line ${sl.batch}`);
  }
  if (sl.repack) {
    const rr = await gql(
      `mutation($s: String!, $i: InsertRepackInput!) { insertRepack(storeId: $s, input: $i) { __typename ... on InsertRepackError { error { description } } } }`,
      { s: storeId, i: { stockLineId: id, numberOfPacks: sl.repack.packs, newPackSize: sl.repack.newPackSize, newLocationId: locationId(sl.repack.location) } }
    );
    ok(rr.insertRepack, 'InvoiceNode', `repack ${sl.batch}`);
  }
  for (const v of sl.vvmChanges ?? []) {
    const vr = await gql(
      `mutation($s: String!, $i: InsertVVMStatusLogInput!) { insertVvmStatusLog(storeId: $s, input: $i) { __typename } }`,
      { s: storeId, i: { id: crypto.randomUUID(), stockLineId: id, statusId: await vvmStatusId(v.status), comment: v.comment } }
    );
    ok(vr.insertVvmStatusLog, 'VvmstatusLogNode', `VVM change ${sl.batch}`);
  }
  console.log(`made  stock line ${sl.item} ${sl.batch} (${sl.packs} x ${sl.packSize}${sl.repack ? ', repacked' : ''}${sl.vvmChanges ? ', VVM history' : ''})`);
}

// ---------------------------------------------------------------------------
// Catalogue: item variants with packaging, a vaccine-diluent bundle and
// ancillary supplies. Central data, so the API calls go through
// `centralServer` (the docs stack runs as a central server). The items
// themselves (syringe, safety box, MR vaccine and diluent) come from the
// overlay. Fixed ids, so every call is an idempotent upsert.

const CEREUS = '02FA57103C9E4AB78B4CA3C849AF5ACF';
const ASPEN = 'C157BDE3DA6D43F78B52FD521149DE4F';
const COOL_ROOM = '84AA2B7A18694A2AB1E84DCABAD19617';
const packaging = (id, sizes) =>
  sizes.map(([name, packSize, volumePerUnit], i) => ({ id: `${id}_pack_${i + 1}`, name, packagingLevel: i + 1, packSize, volumePerUnit }));
// Volume per unit is in litres (a 10-dose vial is about 2 cm³ per dose).
const VARIANTS = [
  { id: 'docs_variant_dpt_10', item: '07_9898', name: 'DPT 10-dose vial', manufacturerId: CEREUS, locationTypeId: COOL_ROOM, vvmType: 'VVM14',
    packaging: [['Vial', 1, 0.0021], ['Box', 10, 0.0026], ['Carton', 500, 0.0031]] },
  { id: 'docs_variant_dpt_20', item: '07_9898', name: 'DPT 20-dose vial', manufacturerId: ASPEN, locationTypeId: COOL_ROOM, vvmType: 'VVM7',
    packaging: [['Vial', 1, 0.0016], ['Box', 20, 0.002]] },
  { id: 'docs_variant_mr_10', item: 'MR-VAC10', name: 'MR 10-dose vial', manufacturerId: CEREUS, locationTypeId: COOL_ROOM, vvmType: 'VVM30',
    packaging: [['Vial', 1, 0.0025], ['Box', 50, 0.003]] },
  { id: 'docs_variant_mr_dil', item: 'MR-DIL05', name: 'MR diluent 5ml', manufacturerId: CEREUS,
    packaging: [['Ampoule', 1, 0.0058], ['Box', 50, 0.0064]] },
  // Unbundled, for the add-bundled-item window (BCG vaccine + its diluent).
  { id: 'docs_variant_bcg_20', item: 'BCG-VAC20', name: 'BCG 20-dose ampoule', manufacturerId: CEREUS, locationTypeId: COOL_ROOM, vvmType: 'VVM30',
    packaging: [['Ampoule', 1, 0.0012], ['Box', 10, 0.0019]] },
  { id: 'docs_variant_bcg_dil', item: 'BCG-DIL01', name: 'BCG diluent 1ml', manufacturerId: CEREUS,
    packaging: [['Ampoule', 1, 0.0021], ['Box', 10, 0.0027]] },
];
for (const v of VARIANTS) {
  const r = await gql(
    `mutation($s: String!, $i: UpsertItemVariantInput!) { centralServer { itemVariant { upsertItemVariant(storeId: $s, input: $i) { __typename ... on UpsertItemVariantError { error { description } } } } } }`,
    {
      s: storeId,
      i: {
        id: v.id, itemId: await itemId(v.item), name: v.name,
        manufacturerId: { value: v.manufacturerId }, locationTypeId: { value: v.locationTypeId ?? null }, vvmType: { value: v.vvmType ?? null },
        packagingVariants: packaging(v.id, v.packaging),
      },
    }
  );
  ok(r.centralServer.itemVariant.upsertItemVariant, 'ItemVariantNode', `variant ${v.name}`);
}
console.log(`made  ${VARIANTS.length} item variants with packaging`);

// The diluent travels with the vaccine: 1 ampoule of diluent per vial.
{
  const r = await gql(
    `mutation($s: String!, $i: UpsertBundledItemInput!) { centralServer { bundledItem { upsertBundledItem(storeId: $s, input: $i) { __typename ... on UpsertBundledItemError { error { description } } } } } }`,
    { s: storeId, i: { id: 'docs_bundle_mr_dil', principalItemVariantId: 'docs_variant_mr_10', bundledItemVariantId: 'docs_variant_mr_dil', ratio: 1 } }
  );
  ok(r.centralServer.bundledItem.upsertBundledItem, 'BundledItemNode', 'bundle MR diluent');
  console.log('made  bundle MR 10-dose vial + MR diluent 5ml');
}

// Ancillary supplies, as in the docs' example: 1.1 syringes per dose (10%
// wastage), one safety box per 100.
const ANCILLARY = [
  { id: 'docs_anc_dpt_syringe', item: '07_9898', ancillary: 'SYR-AD05', itemQuantity: 1, ancillaryQuantity: 1.1 },
  { id: 'docs_anc_dpt_box', item: '07_9898', ancillary: 'SAFE-BOX5', itemQuantity: 100, ancillaryQuantity: 1 },
  { id: 'docs_anc_mr_syringe', item: 'MR-VAC10', ancillary: 'SYR-AD05', itemQuantity: 1, ancillaryQuantity: 1.1 },
];
for (const a of ANCILLARY) {
  const r = await gql(
    `mutation($s: String!, $i: UpsertAncillaryItemInput!) { centralServer { ancillaryItem { upsertAncillaryItem(storeId: $s, input: $i) { __typename ... on UpsertAncillaryItemError { error { __typename description } } } } } }`,
    { s: storeId, i: { id: a.id, itemId: await itemId(a.item), ancillaryItemId: await itemId(a.ancillary), itemQuantity: a.itemQuantity, ancillaryQuantity: a.ancillaryQuantity } }
  );
  ok(r.centralServer.ancillaryItem.upsertAncillaryItem, 'AncillaryItemNode', `ancillary ${a.id}`);
}
console.log(`made  ${ANCILLARY.length} ancillary supply links`);

// Stock of the MR and BCG vaccines and the MR diluent at GRY: the items list shows items
// that are visible (on a master list) or in stock, and these three are on no
// master list (see the overlay). Upserts update the variants on a rerun;
// stock lines are skipped by batch.
const CATALOGUE_STOCK = [
  { item: 'MR-VAC10', batch: 'MR2609', packs: 30, packSize: 1, variant: 'docs_variant_mr_10' },
  { item: 'MR-DIL05', batch: 'MRD2609', packs: 30, packSize: 1, variant: 'docs_variant_mr_dil' },
  { item: 'BCG-VAC20', batch: 'BCG2610', packs: 20, packSize: 1, variant: 'docs_variant_bcg_20' },
];
const haveStock = new Set(
  (await gql(`query($s: String!) { stockLines(storeId: $s, page: { first: 1000 }) { ... on StockLineConnector { nodes { batch } } } }`, { s: storeId }))
    .stockLines.nodes.map((n) => n.batch)
);
for (const sl of CATALOGUE_STOCK) {
  if (haveStock.has(sl.batch)) { console.log(`skip  stock line ${sl.item} ${sl.batch}`); continue; }
  const r = await gql(
    `mutation($s: String!, $i: InsertStockLineInput!) { insertStockLine(storeId: $s, input: $i) { __typename ... on InsertStockLineError { error { description } } } }`,
    {
      s: storeId,
      i: {
        id: crypto.randomUUID(), itemId: await itemId(sl.item), batch: sl.batch, numberOfPacks: sl.packs, packSize: sl.packSize,
        costPricePerPack: 0, sellPricePerPack: 0, expiryDate: monthsFromNow(21), onHold: false,
        location: { value: locationId('COOL-01') }, reasonOptionId: positiveReason, itemVariantId: sl.variant,
      },
    }
  );
  ok(r.insertStockLine, 'StockLineNode', `stock line ${sl.batch}`);
  console.log(`made  stock line ${sl.item} ${sl.batch}`);
}

// ---------------------------------------------------------------------------
// Cold chain: the e2e data-setup creates GRY's equipment, sensors, readings
// and breaches through the API (assets, the cold-chain REST API), with test
// names and flat readings. Rename them to what a district store would have,
// retire the filler sensors the sensor-list tests page through, and resend
// the readings with a realistic daily swing and noise. The breach windows and
// their timing (relative to stack start) are kept: the Monitoring shots rely
// on an ongoing hot breach, ended hot and cold ones, and an acknowledged one.

const SENSORS = {
  'e2e-cce-sensor-a': { name: 'Cold room', location: 'COLD-01', base: 4.2 },
  'e2e-cce-sensor-b': { name: 'Fridge 2 (+5°C)', location: 'FRIDGE-2 +5°C', base: 5.0 },
  'e2e-cce-sensor-c': { name: 'Fridge 3 (+5°C)', location: 'FRIDGE-3 +5°C', base: 4.6 },
  'e2e-ccs-primary': { name: 'Vaccine store A', location: 'VAC-A', base: 4.8 },
  'e2e-ccs-mover': { name: 'Vaccine store A, back shelf', location: 'VAC-A', base: 5.3 },
  'e2e-ccs-placer': { name: 'Fridge 1 (+5°C)', location: 'FRIDGE-1 +5°C', base: 4.4 },
  'e2e-ccs-unplaced': { name: 'Spare sensor', location: null },
  'e2e-ccs-retired': { name: 'Old cold room sensor', active: false },
  'e2e-ccs-cycle': { name: 'Vaccine store B', active: false },
  'e2e-ccs-stripped': { name: 'Returned sensor', active: false },
};
for (let i = 1; i <= 16; i++) {
  const n = String(i).padStart(2, '0');
  SENSORS[`e2e-ccs-fill-${n}`] = { name: `Retired sensor ${n}`, active: false };
}
const sensorsNow = new Map(
  (await gql(`query($s: String!) { sensors(storeId: $s, page: { first: 100 }) { ... on SensorConnector { nodes { id name isActive location { id } } } } }`, { s: storeId }))
    .sensors.nodes.map((n) => [n.id, n])
);
let sensorsChanged = 0;
for (const [id, want] of Object.entries(SENSORS)) {
  const have = sensorsNow.get(id);
  if (!have) throw new Error(`no sensor ${id} at ${STORE_CODE}`);
  const locId = want.location === undefined ? have.location?.id ?? null : want.location && locationId(want.location);
  const active = want.active ?? true;
  if (have.name === want.name && have.isActive === active && (have.location?.id ?? null) === locId) continue;
  const r = await gql(
    `mutation($s: String!, $i: UpdateSensorInput!) { updateSensor(storeId: $s, input: $i) { __typename } }`,
    { s: storeId, i: { id, name: want.name, isActive: active, locationId: { value: locId } } }
  );
  ok(r.updateSensor, 'SensorNode', `sensor ${id}`);
  sensorsChanged++;
}
console.log(sensorsChanged ? `made  ${sensorsChanged} sensors renamed or retired` : 'skip  sensors: renamed already');

// Readings: resent through the cold-chain REST API, which upserts by id (and
// takes the sensor's current location, hence after the moves above). The value
// is a function of the log id and time, so a rerun sends the same numbers.
const restLogin = await fetch(`${BASE}/coldchain/v1/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS }),
});
if (!restLogin.ok) throw new Error(`cold-chain login: ${restLogin.status} ${await restLogin.text()}`);
const coldCookie = (restLogin.headers.get('set-cookie') ?? '').split(';')[0];
const hash = (s) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10000) / 10000;
};
const logs = (
  await gql(`query($s: String!) { temperatureLogs(storeId: $s, page: { first: 20000 }) { ... on TemperatureLogConnector { nodes { id datetime temperature sensor { id } temperatureBreach { id } } } } }`, { s: storeId })
).temperatureLogs.nodes;
// The Fridge 3 minute readings (below) are generated whole; resend only the e2e ones.
const fridge3Minutes = logs.filter((l) => l.id.startsWith('docs-fridge3-')).length;
logs.splice(0, logs.length, ...logs.filter((l) => !l.id.startsWith('docs-fridge3-')));
const reading = (log) => {
  const t = Date.parse(log.datetime) / 1000;
  const noise = hash(log.id) - 0.5;
  const base = SENSORS[log.sensor.id]?.base ?? 5;
  let v;
  if (log.temperatureBreach && log.temperature > 8) v = 8.5 + 1.4 * hash(`${log.id}h`) + 0.3 * Math.sin(t / 1800);
  else if (log.temperatureBreach && log.temperature < 2) v = 1.2 - 1.6 * hash(`${log.id}c`) - 0.2 * Math.sin(t / 1800);
  else v = base + 0.9 * Math.sin((2 * Math.PI * t) / 86400 + base) + 0.35 * Math.sin((2 * Math.PI * t) / 10800) + 0.5 * noise;
  if (!log.temperatureBreach) v = Math.min(7.6, Math.max(2.4, v));
  return Math.round(v * 10) / 10;
};
const restLogs = logs.map((l) => ({
  id: l.id, sensorId: l.sensor.id, timestamp: Math.round(Date.parse(l.datetime) / 1000),
  temperature: reading(l), temperatureBreachId: l.temperatureBreach?.id ?? null,
}));
const putLogs = await fetch(`${BASE}/coldchain/v1/temperature-log`, {
  method: 'PUT', headers: { 'content-type': 'application/json', cookie: coldCookie }, body: JSON.stringify(restLogs),
});
if (!putLogs.ok) throw new Error(`resend readings: ${putLogs.status} ${(await putLogs.text()).slice(0, 300)}`);
console.log(`made  ${restLogs.length} temperature readings resent with realistic values`);

// Fridge 3 logs every minute: 7 days of readings, more than the chart's
// 8640-point cap, for the "too much data" warning. Readings inside its 24
// short hot breaches carry the breach. Skipped once there.
const FRIDGE3 = 'e2e-cce-sensor-c';
if (fridge3Minutes > 5000) console.log('skip  Fridge 3 minute readings');
else {
  const breaches3 = (
    await gql(`query($s: String!) { temperatureBreaches(storeId: $s, filter: { sensor: { id: { equalTo: "${FRIDGE3}" } } }, page: { first: 100 }) { ... on TemperatureBreachConnector { nodes { id startDatetime endDatetime } } } }`, { s: storeId })
  ).temperatureBreaches.nodes.map((b) => ({ id: b.id, from: Date.parse(b.startDatetime) / 1000, to: b.endDatetime ? Date.parse(b.endDatetime) / 1000 : Infinity }));
  const end = Math.floor(Date.now() / 60000) * 60;
  const minuteLogs = [];
  for (let t = end - 7 * 86400; t < end; t += 60) {
    const br = breaches3.find((b) => b.from <= t && t <= b.to);
    const id = `docs-fridge3-${t}`;
    const v = br
      ? 8.4 + 1.2 * hash(`${id}h`)
      : Math.min(7.6, Math.max(2.4, 4.6 + 0.9 * Math.sin((2 * Math.PI * t) / 86400 + 4.6) + 0.35 * Math.sin((2 * Math.PI * t) / 10800) + 0.4 * (hash(id) - 0.5)));
    minuteLogs.push({ id, sensorId: FRIDGE3, timestamp: t, temperature: Math.round(v * 10) / 10, temperatureBreachId: br?.id ?? null });
  }
  for (let i = 0; i < minuteLogs.length; i += 2000) {
    const res = await fetch(`${BASE}/coldchain/v1/temperature-log`, {
      method: 'PUT', headers: { 'content-type': 'application/json', cookie: coldCookie }, body: JSON.stringify(minuteLogs.slice(i, i + 2000)),
    });
    if (!res.ok) throw new Error(`Fridge 3 readings: ${res.status} ${(await res.text()).slice(0, 300)}`);
  }
  console.log(`made  ${minuteLogs.length} Fridge 3 minute readings`);
}

// The acknowledged breach's comment.
const ackComment = 'Door left open during the monthly stock count. Stock checked, no vaccines affected.';
const ackd = await gql(
  `mutation($s: String!, $i: UpdateTemperatureBreachInput!) { updateTemperatureBreach(storeId: $s, input: $i) { __typename } }`,
  { s: storeId, i: { id: 'e2e-cce-breach-ended-cold', unacknowledged: false, comment: ackComment } }
);
ok(ackd.updateTemperatureBreach, 'TemperatureBreachNode', 'breach comment');

// Equipment: asset numbers, serials and notes. updateAsset erases assetNumber,
// notes, properties and needsReplacement if left out, so they are sent whole.
const ASSETS = {
  'E2E-CCS-FRIDGE-1': { assetNumber: 'GRY-CCE-001', serial: 'VC60-2207-0412', notes: 'Solar direct drive refrigerator for the vaccine store',
    history: [{ status: 'FUNCTIONING', comment: 'Installed and commissioned', daysAgo: 210 }] },
  'E2E-CCE-CAT-2Z': { assetNumber: 'GRY-CCE-002', serial: 'HTCD160-2109-1188', notes: 'Combined refrigerator and freezer',
    history: [
      { status: 'FUNCTIONING_BUT_NEEDS_ATTENTION', reason: 'Needs servicing', comment: 'Compressor noisy, temperature slow to recover after opening', daysAgo: 95 },
      { status: 'NOT_FUNCTIONING', reason: 'Door seal damaged', comment: 'Door seal split along the bottom edge; vaccines moved to the cold room', daysAgo: 60 },
      { status: 'FUNCTIONING', comment: 'Door seal replaced and compressor serviced by the regional technician', daysAgo: 52, upload: 'service-report-HTCD160.pdf' },
    ],
    upload: 'installation-certificate-HTCD160.pdf' },
  'E2E-CCE-CAT-1Z': { assetNumber: 'GRY-CCE-003', serial: 'RCB324-2003-0761', notes: 'Ice-lined refrigerator, kept as back-up' },
  'E2E-CCE-ROOM-A': { assetNumber: 'GRY-CR-001', serial: 'CR-2018-004', notes: 'Walk-in cold room, +2°C to +8°C',
    // The e2e data has a 2024 mapping entry; this is the latest one.
    history: [
      { type: 'TEMPERATURE_MAPPING', comment: 'Mapping after the cooling unit was replaced. Shelves near the evaporator run cold; vaccines moved off the top shelf.', daysAgo: 400 },
      { type: 'TEMPERATURE_MAPPING', comment: 'Annual temperature mapping by the regional team. Warmest point is by the door.', daysAgo: 40 },
    ] },
  'E2E-CCE-ROOM-B': { assetNumber: 'GRY-FR-001', serial: 'FR-2018-002', notes: 'Walk-in freezer room, -25°C to -15°C' },
  'E2E-CCE-NOSTATUS': { assetNumber: 'GRY-CCE-004', serial: null, notes: 'New refrigerator, awaiting installation',
    history: [{ status: 'NOT_IN_USE', reason: 'Awaiting installation', comment: 'Delivered, waiting for the solar panel mounting', daysAgo: 12 }] },
};
const logReasons = new Map(
  (await gql(`query($s: String!) { assetLogReasons(storeId: $s, page: { first: 100 }) { ... on AssetLogReasonConnector { nodes { id reason } } } }`, { s: storeId })).assetLogReasons.nodes.map((n) => [n.reason, n.id])
);
let assetsRenamed = 0;
for (const [oldNumber, want] of Object.entries(ASSETS)) {
  const found = (
    await gql(`query($s: String!, $n: String!) { assets(storeId: $s, filter: { assetNumber: { equalTo: $n } }) { ... on AssetConnector { nodes { id notes properties needsReplacement } } } }`, { s: storeId, n: oldNumber })
  ).assets.nodes[0];
  if (!found) continue;
  const r = await gql(
    `mutation($s: String!, $i: UpdateAssetInput!) { updateAsset(storeId: $s, input: $i) { __typename } }`,
    { s: storeId, i: { id: found.id, assetNumber: want.assetNumber, notes: want.notes, properties: found.properties, needsReplacement: found.needsReplacement ?? false, serialNumber: { value: want.serial } } }
  );
  ok(r.updateAsset, 'AssetNode', `asset ${oldNumber}`);
  for (const h of want.history ?? []) {
    const logId = crypto.randomUUID();
    const l = await gql(
      `mutation($s: String!, $i: InsertAssetLogInput!) { insertAssetLog(storeId: $s, input: $i) { __typename } }`,
      { s: storeId, i: { id: logId, assetId: found.id, status: h.status ?? null, type: h.type ?? null, reasonId: h.reason ? logReasons.get(h.reason) : null, comment: h.comment,
        logDatetime: new Date(Date.now() - h.daysAgo * 86400000).toISOString() } }
    );
    ok(l.insertAssetLog, 'AssetLogNode', `status log on ${want.assetNumber}`);
    if (h.upload) await uploadFile('asset_log', logId, { name: h.upload, type: 'application/pdf' });
  }
  if (want.upload) await uploadFile('asset', found.id, { name: want.upload, type: 'application/pdf' });
  assetsRenamed++;
}
console.log(assetsRenamed ? `made  ${assetsRenamed} assets renamed (with status history and documents)` : 'skip  assets: renamed already');

// ---------------------------------------------------------------------------
// Distribution: customer requisitions and customer returns at GRY. The e2e
// data-setup fills both lists with empty test records from "E2E Facility
// Customer" and "E2E On-Hold Customer" (paging fixtures); the New ones are
// deleted here, so the lists show the docs records. Two of each kind come
// from Slytherin Health Centre (SLY), sent from that store so the transfer
// creates them at GRY, as a customer store's would be; the rest are manual,
// from the two clinics in tools/overlay.json. Transferred records get their
// docs reference once they arrive.

const SLY = (await storeIdFor('SLY')) ?? (() => { throw new Error('no store SLY'); })();
const GRY_NAME_AT_SLY = '6582C406F549451DABDBFE141B34F766';
const customerId = async (name) => {
  const id = (await gql(`query($s: String!, $n: String!) { names(storeId: $s, filter: { isCustomer: true, name: { equalTo: $n } }) { ... on NameConnector { nodes { id } } } }`, { s: storeId, n: name })).names.nodes[0]?.id;
  if (!id) throw new Error(`no customer "${name}" at ${STORE_CODE}: is tools/overlay.json applied?`);
  return id;
};
async function waitFor(fn, what, seconds = 60) {
  for (let i = 0; i < seconds * 2; i++) {
    const r = await fn();
    if (r) return r;
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const responseByRef = async (ref) =>
  (await gql(`query($s: String!, $r: String!) { requisitions(storeId: $s, filter: { type: { equalTo: RESPONSE }, theirReference: { equalTo: $r } }) { ... on RequisitionConnector { nodes { id requisitionNumber } } } }`, { s: storeId, r: ref })).requisitions.nodes[0];

// Clear the e2e paging records that can be deleted (New, no lines).
const e2eRequisitions = (await gql(`query($s: String!) { requisitions(storeId: $s, filter: { type: { equalTo: RESPONSE }, status: { equalTo: NEW }, theirReference: { like: "E2E-CR-PAGE" } }, page: { first: 100 }) { ... on RequisitionConnector { nodes { id } } } }`, { s: storeId })).requisitions.nodes;
for (const r of e2eRequisitions) await gql(`mutation($s: String!, $i: DeleteResponseRequisitionInput!) { deleteResponseRequisition(storeId: $s, input: $i) { __typename } }`, { s: storeId, i: { id: r.id } });
const e2eReturns = (await gql(`query($s: String!) { invoices(storeId: $s, filter: { type: { equalTo: CUSTOMER_RETURN }, status: { equalTo: NEW }, theirReference: { like: "E2E-CRN" } }, page: { first: 100 }) { ... on InvoiceConnector { nodes { id } } } }`, { s: storeId })).invoices.nodes;
for (const r of e2eReturns) await gql(`mutation($s: String!, $id: String!) { deleteCustomerReturn(storeId: $s, id: $id) { __typename } }`, { s: storeId, id: r.id });
if (e2eRequisitions.length || e2eReturns.length) console.log(`made  ${e2eRequisitions.length} e2e customer requisitions and ${e2eReturns.length} e2e customer returns deleted`);

/**
 * Customer requisitions. `from: 'SLY'` is sent from Slytherin Health Centre
 * (requested quantities only: the customer stats come from SLY's own stock);
 * the others are manual, with the customer's figures entered on each line.
 * Units throughout. 048548 Sodium Chloride has no stock at GRY (the "no
 * available stock" message).
 */
const REQUISITIONS = [
  { ref: 'docs-req-sly', from: 'SLY', comment: 'Monthly order', lines: [
    { item: '030453', requested: 500 }, { item: '088882', requested: 300 }, { item: '042744', requested: 40 },
    { item: '050457', requested: 60 }, { item: '038423', requested: 1000 }, { item: '048548', requested: 24 },
  ] },
  { ref: 'docs-req-sly-supplied', from: 'SLY', comment: 'Monthly order', supplyAndShip: true, lines: [
    // Supplied in full and shipped, then Captopril's supply is raised, so it has some remaining to supply.
    { item: '031661', requested: 400, supply: 300, raiseTo: 400 }, { item: '047288', requested: 100, supply: 100 }, { item: '042304', requested: 50, supply: 50 },
  ] },
  { ref: 'docs-req-manual', customer: "St Luke's Mission Clinic", comment: 'Quarterly order, phoned in', lines: [
    { item: '030453', requested: 600, soh: 150, amc: 250, incoming: 0, outgoing: 240, losses: 10, additions: 0, expiring: 0, daysOut: 0 },
    { item: '088882', requested: 400, soh: 80, amc: 160, incoming: 100, outgoing: 170, losses: 0, additions: 0, expiring: 20, daysOut: 0 },
    { item: '037020', requested: 1000, soh: 0, amc: 300, incoming: 0, outgoing: 280, losses: 0, additions: 0, expiring: 0, daysOut: 9 },
    { item: '850804', requested: 200, soh: 45, amc: 60, incoming: 0, outgoing: 55, losses: 5, additions: 0, expiring: 0, daysOut: 0 },
    { item: '030062', requested: 300, soh: 120, amc: 140, incoming: 0, outgoing: 130, losses: 0, additions: 10, expiring: 0, daysOut: 0 },
  ] },
  { ref: 'docs-req-finalised', customer: 'Riverside Community Clinic', comment: 'Monthly order', finalise: true, lines: [
    { item: '030453', requested: 200, supply: 200, soh: 60, amc: 90 }, { item: '038423', requested: 500, supply: 500, soh: 300, amc: 280 },
  ] },
];

for (const req of REQUISITIONS) {
  const found = await responseByRef(req.ref);
  if (found) { console.log(`skip  ${req.ref}: customer requisition #${found.requisitionNumber} exists`); continue; }
  let id;
  const lineIds = new Map(); // item code -> response line id
  if (req.from === 'SLY') {
    const reqId = crypto.randomUUID();
    const c = await gql(`mutation($s: String!, $i: InsertRequestRequisitionInput!) { insertRequestRequisition(storeId: $s, input: $i) { __typename ... on RequisitionNode { requisitionNumber } } }`,
      { s: SLY, i: { id: reqId, otherPartyId: GRY_NAME_AT_SLY, minMonthsOfStock: 1, maxMonthsOfStock: 3, theirReference: req.ref, comment: req.comment } });
    ok(c.insertRequestRequisition, 'RequisitionNode', `request ${req.ref} at SLY`);
    for (const l of req.lines) {
      const lid = crypto.randomUUID();
      const r = await gql(`mutation($s: String!, $i: InsertRequestRequisitionLineInput!) { insertRequestRequisitionLine(storeId: $s, input: $i) { __typename } }`, { s: SLY, i: { id: lid, requisitionId: reqId, itemId: await itemId(l.item, SLY) } });
      ok(r.insertRequestRequisitionLine, 'RequisitionLineNode', `request line ${l.item}`);
      const u = await gql(`mutation($s: String!, $i: UpdateRequestRequisitionLineInput!) { updateRequestRequisitionLine(storeId: $s, input: $i) { __typename } }`, { s: SLY, i: { id: lid, requestedQuantity: l.requested } });
      ok(u.updateRequestRequisitionLine, 'RequisitionLineNode', `request quantity ${l.item}`);
    }
    const sent = await gql(`mutation($s: String!, $i: UpdateRequestRequisitionInput!) { updateRequestRequisition(storeId: $s, input: $i) { __typename } }`, { s: SLY, i: { id: reqId, status: 'SENT' } });
    ok(sent.updateRequestRequisition, 'RequisitionNode', `send ${req.ref}`);
    // The transfer copies the request's reference to the customer requisition.
    id = (await waitFor(() => responseByRef(req.ref), `${req.ref} to reach GRY`)).id;
    const lines = (await gql(`query($s: String!, $id: String!) { requisition(storeId: $s, id: $id) { ... on RequisitionNode { lines { nodes { id item { code } } } } } }`, { s: storeId, id })).requisition.lines.nodes;
    for (const l of lines) lineIds.set(l.item.code, l.id);
  } else {
    id = crypto.randomUUID();
    const c = await gql(`mutation($s: String!, $i: InsertResponseRequisitionInput!) { insertResponseRequisition(storeId: $s, input: $i) { __typename } }`,
      { s: storeId, i: { id, otherPartyId: await customerId(req.customer), minMonthsOfStock: 1, maxMonthsOfStock: 3 } });
    ok(c.insertResponseRequisition, 'RequisitionNode', `create ${req.ref}`);
    const u = await gql(`mutation($s: String!, $i: UpdateResponseRequisitionInput!) { updateResponseRequisition(storeId: $s, input: $i) { __typename } }`, { s: storeId, i: { id, theirReference: req.ref, comment: req.comment } });
    ok(u.updateResponseRequisition, 'RequisitionNode', `reference ${req.ref}`);
    for (const l of req.lines) {
      const lid = crypto.randomUUID();
      const r = await gql(`mutation($s: String!, $i: InsertResponseRequisitionLineInput!) { insertResponseRequisitionLine(storeId: $s, input: $i) { __typename } }`, { s: storeId, i: { id: lid, requisitionId: id, itemId: await itemId(l.item) } });
      ok(r.insertResponseRequisitionLine, 'RequisitionLineNode', `line ${l.item}`);
      lineIds.set(l.item, lid);
    }
  }
  for (const l of req.lines) {
    const input = { id: lineIds.get(l.item) };
    if (!req.from) Object.assign(input, { requestedQuantity: l.requested, stockOnHand: l.soh, initialStockOnHand: l.soh, averageMonthlyConsumption: l.amc, incomingUnits: l.incoming,
      outgoingUnits: l.outgoing, lossInUnits: l.losses, additionInUnits: l.additions, expiringUnits: l.expiring, daysOutOfStock: l.daysOut });
    if (l.supply != null) input.supplyQuantity = l.supply;
    if (Object.keys(input).length === 1) continue;
    const r = await gql(`mutation($s: String!, $i: UpdateResponseRequisitionLineInput!) { updateResponseRequisitionLine(storeId: $s, input: $i) { __typename } }`, { s: storeId, i: input });
    ok(r.updateResponseRequisitionLine, 'RequisitionLineNode', `${req.ref} line ${l.item}`);
  }
  let shipped = '';
  if (req.supplyAndShip) {
    const s = await gql(`mutation($s: String!, $i: CreateRequisitionShipmentInput!) { createRequisitionShipment(storeId: $s, input: $i) { __typename ... on InvoiceNode { invoiceNumber } } }`, { s: storeId, i: { responseRequisitionId: id } });
    ok(s.createRequisitionShipment, 'InvoiceNode', `shipment from ${req.ref}`);
    shipped = `, outbound #${s.createRequisitionShipment.invoiceNumber}`;
    for (const l of req.lines.filter((x) => x.raiseTo)) {
      const r = await gql(`mutation($s: String!, $i: UpdateResponseRequisitionLineInput!) { updateResponseRequisitionLine(storeId: $s, input: $i) { __typename } }`, { s: storeId, i: { id: lineIds.get(l.item), supplyQuantity: l.raiseTo } });
      ok(r.updateResponseRequisitionLine, 'RequisitionLineNode', `raise supply ${l.item}`);
    }
  }
  if (req.finalise) {
    const r = await gql(`mutation($s: String!, $i: UpdateResponseRequisitionInput!) { updateResponseRequisition(storeId: $s, input: $i) { __typename } }`, { s: storeId, i: { id, status: 'FINALISED' } });
    ok(r.updateResponseRequisition, 'RequisitionNode', `finalise ${req.ref}`);
  }
  console.log(`made  ${req.ref}: customer requisition (${req.lines.length} lines${req.from ? ', sent from SLY' : ''}${shipped}${req.finalise ? ', finalised' : ''})`);
}

/**
 * Customer returns. Manual ones carry their own batches; the SLY ones are
 * supplier returns of SLY's bandage stock, shipped to GRY (the "automatic"
 * banner). Received and verified returns add stock, so they use the items the
 * inbound shots already receive.
 */
const returnReasons = new Map((await gql(`{ returnReasons(page: { first: 50 }) { ... on ReturnReasonConnector { nodes { id reason } } } }`)).returnReasons.nodes.map((n) => [n.reason, n.id]));
const returnReasonId = (r) => returnReasons.get(r) ?? (() => { throw new Error(`no return reason "${r}": is tools/overlay.json applied?`); })();
const RETURNS = [
  { ref: 'docs-ret-manual', customer: "St Luke's Mission Clinic", lines: [
    { item: '030453', batch: 'AMX2405', expiry: '2027-03-31', packSize: 100, packs: 2, reason: 'Damaged in transit', note: 'Two boxes crushed' },
    { item: '030453', batch: 'AMX2411', expiry: '2027-09-30', packSize: 100, packs: 1, reason: 'Over-supplied' },
    { item: '088882', batch: 'IBU2402', expiry: '2026-12-31', packSize: 100, packs: 3, reason: 'Wrong item supplied', note: 'Ordered paracetamol' },
  ] },
  { ref: 'docs-ret-received', customer: 'Riverside Community Clinic', status: ['RECEIVED'], lines: [
    { item: '031661', batch: 'CPT2406', expiry: '2027-06-30', packSize: 100, packs: 2, reason: 'Over-supplied' },
    { item: '042304', batch: 'CLX2402', expiry: '2026-02-28', packSize: 10, packs: 1, reason: 'Expired on arrival' },
  ] },
  { ref: 'docs-ret-verified', customer: "St Luke's Mission Clinic", status: ['RECEIVED', 'VERIFIED'], lines: [
    { item: '047288', batch: 'BPN2311', expiry: '2026-11-30', packSize: 10, packs: 2, reason: 'Damaged in transit' },
  ] },
  { ref: 'docs-ret-sly-shipped', fromSly: { packs: 20, reason: 'Damaged in transit', note: 'Wet in storage' } },
  { ref: 'docs-ret-sly-received', fromSly: { packs: 10, reason: 'Over-supplied' }, status: ['RECEIVED'] },
];
const returnByRef = async (ref) =>
  (await gql(`query($s: String!, $r: String!) { invoices(storeId: $s, filter: { type: { equalTo: CUSTOMER_RETURN }, theirReference: { equalTo: $r } }) { ... on InvoiceConnector { nodes { id invoiceNumber } } } }`, { s: storeId, r: ref })).invoices.nodes[0];

// SLY's bandage stock line has a test batch name; give it a realistic one (it shows on the returns).
const slyBandage = (await gql(`query($s: String!) { stockLines(storeId: $s, filter: { itemCodeOrName: { equalTo: "201116" } }) { ... on StockLineConnector { nodes { id batch } } } }`, { s: SLY })).stockLines.nodes[0];
if (!slyBandage) throw new Error('no bandage stock at SLY');
if (slyBandage.batch !== 'BND2406') {
  const r = await gql(`mutation($s: String!, $i: UpdateStockLineInput!) { updateStockLine(storeId: $s, input: $i) { __typename } }`, { s: SLY, i: { id: slyBandage.id, batch: 'BND2406', expiryDate: { value: '2028-06-30' } } });
  ok(r.updateStockLine, 'StockLineNode', 'rename SLY bandage batch');
}

for (const ret of RETURNS) {
  const found = await returnByRef(ret.ref);
  if (found) { console.log(`skip  ${ret.ref}: customer return #${found.invoiceNumber} exists`); continue; }
  let id;
  if (ret.fromSly) {
    const sid = crypto.randomUUID();
    const c = await gql(`mutation($s: String!, $i: SupplierReturnInput!) { insertSupplierReturn(storeId: $s, input: $i) { __typename ... on InvoiceNode { invoiceNumber } } }`,
      { s: SLY, i: { id: sid, supplierId: GRY_NAME_AT_SLY, theirReference: ret.ref, supplierReturnLines: [{ id: crypto.randomUUID(), stockLineId: slyBandage.id, numberOfPacksToReturn: ret.fromSly.packs, reasonId: returnReasonId(ret.fromSly.reason), note: ret.fromSly.note }] } });
    ok(c.insertSupplierReturn, 'InvoiceNode', `supplier return ${ret.ref} at SLY`);
    for (const status of ['PICKED', 'SHIPPED']) {
      const u = await gql(`mutation($s: String!, $i: UpdateSupplierReturnInput!) { updateSupplierReturn(storeId: $s, input: $i) { __typename } }`, { s: SLY, i: { id: sid, status } });
      ok(u.updateSupplierReturn, 'InvoiceNode', `${ret.ref} ${status}`);
    }
    const n = c.insertSupplierReturn.invoiceNumber;
    // The transfer sets the reference to "From invoice number: N (<SLY's reference>)".
    id = (await waitFor(async () => (await gql(`query($s: String!) { invoices(storeId: $s, filter: { type: { equalTo: CUSTOMER_RETURN } }, page: { first: 200 }) { ... on InvoiceConnector { nodes { id otherPartyName theirReference } } } }`, { s: storeId }))
      .invoices.nodes.find((x) => x.otherPartyName === 'Slytherin Health Centre' && x.theirReference?.includes(ret.ref)), `${ret.ref} to reach GRY`)).id;
    const u = await gql(`mutation($s: String!, $i: UpdateCustomerReturnInput!) { updateCustomerReturn(storeId: $s, input: $i) { __typename } }`, { s: storeId, i: { id, theirReference: ret.ref } });
    ok(u.updateCustomerReturn, 'InvoiceNode', `reference ${ret.ref}`);
  } else {
    id = crypto.randomUUID();
    const lines = [];
    for (const l of ret.lines) lines.push({ id: crypto.randomUUID(), itemId: await itemId(l.item), batch: l.batch, expiryDate: l.expiry, packSize: l.packSize, numberOfPacksReturned: l.packs, reasonId: returnReasonId(l.reason), note: l.note });
    const c = await gql(`mutation($s: String!, $i: CustomerReturnInput!) { insertCustomerReturn(storeId: $s, input: $i) { __typename } }`,
      { s: storeId, i: { id, customerId: await customerId(ret.customer), theirReference: ret.ref, customerReturnLines: lines } });
    ok(c.insertCustomerReturn, 'InvoiceNode', `create ${ret.ref}`);
  }
  for (const status of ret.status ?? []) {
    const u = await gql(`mutation($s: String!, $i: UpdateCustomerReturnInput!) { updateCustomerReturn(storeId: $s, input: $i) { __typename } }`, { s: storeId, i: { id, status } });
    ok(u.updateCustomerReturn, 'InvoiceNode', `${ret.ref} ${status}`);
  }
  console.log(`made  ${ret.ref}: customer return${ret.fromSly ? ' (shipped from SLY)' : ''}${ret.status ? `, ${ret.status.at(-1)}` : ''}`);
}

// ===========================================================================
// Replenishment at GRY: internal orders, purchase orders, supplier returns and
// an R&R form. The e2e run leaves 20 empty draft internal orders (E2E-IO-PAGE-N)
// and three empty New supplier returns at GRY; they would fill the lists, so
// they go first.

const requestReqs = async (sid = storeId) =>
  (await gql(`query($s: String!) { requisitions(storeId: $s, filter: { type: { equalTo: REQUEST } }, page: { first: 500 }) {
     ... on RequisitionConnector { nodes { id requisitionNumber status theirReference lines { totalCount } } } } }`, { s: sid })).requisitions.nodes;
{
  const junk = (await requestReqs()).filter((r) => r.status === 'DRAFT' && r.lines.totalCount === 0 && (!r.theirReference || r.theirReference.startsWith('E2E-IO-PAGE')));
  for (const r of junk) {
    const d = await gql(`mutation($s: String!, $i: DeleteRequestRequisitionInput!) { deleteRequestRequisition(storeId: $s, input: $i) { __typename } }`, { s: storeId, i: { id: r.id } });
    ok(d.deleteRequestRequisition, 'DeleteResponse', `delete internal order #${r.requisitionNumber}`);
  }
  const emptyReturns = (await gql(`query($s: String!) { invoices(storeId: $s, filter: { type: { equalTo: SUPPLIER_RETURN }, status: { equalTo: NEW } }) {
     ... on InvoiceConnector { nodes { id theirReference lines { totalCount } } } } }`, { s: storeId })).invoices.nodes.filter((x) => x.lines.totalCount === 0 && !x.theirReference);
  for (const x of emptyReturns) {
    const d = await gql(`mutation($s: String!, $id: String!) { deleteSupplierReturn(storeId: $s, id: $id) { __typename } }`, { s: storeId, id: x.id });
    ok(d.deleteSupplierReturn, 'DeleteResponse', 'delete empty supplier return');
  }
  if (junk.length || emptyReturns.length) console.log(`made  ${junk.length} empty e2e internal orders and ${emptyReturns.length} empty supplier returns deleted`);
}

// --- Internal orders --------------------------------------------------------
const GRY_INTERNAL_ORDERS = [
  {
    ref: 'docs-io-draft',
    supplier: 'General Warehouse',
    comment: 'Monthly order',
    min: 1,
    lines: [
      { item: '030453', qty: 2000 }, // Amoxicillin 250mg tabs
      { item: '088882', qty: 1500 }, // Ibuprofen 200mg
      { item: '031661', qty: 800 }, // Captopril 25mg
      { item: '047288', qty: 120 }, // Benzylpenicillin injection
      { item: '038423', qty: 1000 }, // Salbutamol 2mg
      { item: '042744', qty: 60, comment: 'Running low after outbreak' }, // Diazepam injection
      { item: '037020' }, // Paracetamol: left at the suggested quantity
    ],
  },
  {
    ref: 'docs-io-sent',
    supplier: 'General Warehouse',
    comment: 'Top-up for vaccination campaign',
    lines: [
      { item: '07_9898', qty: 400 }, // DPT vaccine
      { item: 'BCG-VAC20', qty: 200 },
      { item: 'MR-VAC10', qty: 300 },
      { item: 'MR-DIL05', qty: 300 },
    ],
    send: true,
  },
  {
    // Draft with vaccines that have ancillary items (syringes, safety boxes)
    // but none of the ancillaries on it: the ancillary banner offers to add them.
    ref: 'docs-io-ancillary',
    supplier: 'General Warehouse',
    comment: 'Vaccines for outreach sessions',
    lines: [
      { item: '07_9898', qty: 500 },
      { item: 'MR-VAC10', qty: 200 },
    ],
  },
  {
    // The same with the ancillaries added: their lines carry the "Ancillary of" icon.
    ref: 'docs-io-ancillary-added',
    supplier: 'General Warehouse',
    comment: 'Vaccines for outreach sessions',
    lines: [
      { item: '07_9898', qty: 500 },
      { item: 'SYR-AD05', qty: 550 },
      { item: 'SAFE-BOX5', qty: 5 },
    ],
  },
  {
    // A new order with no lines and no reference, for the "new order" shots.
    // The cleanup above deletes it on a rerun, so it is made again each time.
    ref: null,
    label: 'empty internal order',
    supplier: 'General Warehouse',
    lines: [],
  },
  // Approval: FEAT and its supplier store need authorisation (store
  // preferences), so FEAT's internal orders show an Auth status. The statuses
  // themselves come from mSupply's remote authorisation; tools/approvals.sql
  // sets them after seeding (see local-stack.sh).
  { ref: 'docs-io-auth-approved', store: 'FEAT', supplier: 'General Warehouse', comment: 'Quarterly order', send: true, lines: [
    { item: '030453', qty: 3000 }, { item: '088882', qty: 2000 }, { item: '042744', qty: 100 },
  ] },
  { ref: 'docs-io-auth-pending', store: 'FEAT', supplier: 'General Warehouse', comment: 'Emergency top-up', send: true, lines: [
    { item: '030062', qty: 500 }, { item: '050457', qty: 60 },
  ] },
  // ...and FEAT's customer requisitions, sent from SLY (overlay makes FEAT a
  // supplier of SLY), for the remote authorisation requisition shots.
  { ref: 'docs-req-auth-approved', store: 'SLY', supplier: 'Feature Test Store', comment: 'Monthly order', send: true, lines: [
    { item: '030453', qty: 1000 }, { item: '088882', qty: 600 }, { item: '038423', qty: 400 },
  ] },
  { ref: 'docs-req-auth-pending', store: 'SLY', supplier: 'Feature Test Store', comment: 'Monthly order', send: true, lines: [
    { item: '042744', qty: 40 }, { item: '050457', qty: 30 },
  ] },
];
for (const io of GRY_INTERNAL_ORDERS) {
  const sid = io.store ? await storeIdFor(io.store) : storeId;
  const name = io.ref ?? io.label;
  const found = io.ref && (await requestReqs(sid)).find((r) => r.theirReference === io.ref);
  if (found) { console.log(`skip  ${name}: internal order #${found.requisitionNumber} exists`); continue; }
  const id = crypto.randomUUID();
  const c = await gql(`mutation($s: String!, $i: InsertRequestRequisitionInput!) { insertRequestRequisition(storeId: $s, input: $i) { __typename } }`,
    { s: sid, i: { id, otherPartyId: await supplierIdAt(sid, io.supplier), theirReference: io.ref, comment: io.comment, minMonthsOfStock: io.min ?? 0, maxMonthsOfStock: 3 } });
  ok(c.insertRequestRequisition, 'RequisitionNode', `create ${name}`);
  for (const l of io.lines) {
    const lineId = crypto.randomUUID();
    const li = await gql(`mutation($s: String!, $i: InsertRequestRequisitionLineInput!) { insertRequestRequisitionLine(storeId: $s, input: $i) { __typename } }`,
      { s: sid, i: { id: lineId, itemId: await itemId(l.item, sid), requisitionId: id } });
    ok(li.insertRequestRequisitionLine, 'RequisitionLineNode', `line ${l.item} on ${name}`);
    if (l.qty != null || l.comment) {
      const lu = await gql(`mutation($s: String!, $i: UpdateRequestRequisitionLineInput!) { updateRequestRequisitionLine(storeId: $s, input: $i) { __typename } }`,
        { s: sid, i: { id: lineId, requestedQuantity: l.qty, comment: l.comment } });
      ok(lu.updateRequestRequisitionLine, 'RequisitionLineNode', `quantity ${l.item} on ${name}`);
    }
  }
  if (io.send) {
    const u = await gql(`mutation($s: String!, $i: UpdateRequestRequisitionInput!) { updateRequestRequisition(storeId: $s, input: $i) { __typename } }`, { s: sid, i: { id, status: 'SENT' } });
    ok(u.updateRequestRequisition, 'RequisitionNode', `send ${name}`);
  }
  console.log(`made  ${name}: internal order${io.store ? ` at ${io.store}` : ''} to ${io.supplier} (${io.lines.length} lines${io.send ? ', Sent' : ''})`);
}

// --- More purchase orders ---------------------------------------------------
// docs-po-new is New with lines (add/edit/delete lines, the status sequence at
// its start); docs-po-confirmed is Confirmed with a document (Documents tab).
const MORE_POS = [
  { ref: 'docs-po-new', comment: 'Annual tender: essential medicines', lines: [
    { item: '030453', packSize: 1000, units: 50000, price: 18.5 },
    { item: '088882', packSize: 1000, units: 30000, price: 9.2 },
    { item: '038423', packSize: 100, units: 20000, price: 3.1 },
    { item: '042744', packSize: 10, units: 500, price: 6.75 },
  ] },
  // No reference and no lines: the "new purchase order" shots. Found by being
  // the only New order without lines.
  { ref: null, label: 'empty purchase order', lines: [] },
  // After "Add from master list": one zero-quantity line per item on the list.
  { ref: 'docs-po-master-list', masterList: 'District Store', lines: [] },
  { ref: 'docs-po-confirmed', comment: 'Vaccines for Q1', status: ['CONFIRMED'], upload: 'proforma-invoice-Q1.pdf', lines: [
    { item: '07_9898', packSize: 10, units: 2000, price: 21.0 },
    { item: 'BCG-VAC20', packSize: 20, units: 1000, price: 14.0 },
    { item: 'MR-VAC10', packSize: 10, units: 1500, price: 32.5 },
  ] },
];
{
  const existing = (await gql(`query($s: String!) { purchaseOrders(storeId: $s, page: { first: 500 }) { ... on PurchaseOrderConnector { nodes { id reference status lines { totalCount } } } } }`, { s: storeId })).purchaseOrders.nodes;
  for (const po of MORE_POS) {
    const there = po.ref ? existing.find((p) => p.reference === po.ref) : existing.find((p) => !p.reference && p.status === 'NEW' && p.lines.totalCount === 0);
    if (there) { console.log(`skip  ${po.ref ?? po.label}: purchase order exists`); continue; }
    const poId = crypto.randomUUID();
    const r = await gql(`mutation($s: String!, $i: InsertPurchaseOrderInput!) { insertPurchaseOrder(storeId: $s, input: $i) { __typename } }`,
      { s: storeId, i: { id: poId, supplierId: await supplierIdAt(storeId, INBOUND_SUPPLIER) } });
    if (r.insertPurchaseOrder.__typename !== 'IdResponse') fail(r, `create ${po.ref}`);
    if (po.ref) await setPo({ id: poId, reference: po.ref, comment: po.comment }, `reference on ${po.ref}`);
    if (po.masterList) {
      const ml = (await gql(`query($s: String!, $n: String!) { masterLists(storeId: $s, filter: { name: { equalTo: $n }, existsForStoreId: { equalTo: $s } }) { ... on MasterListConnector { nodes { id } } } }`, { s: storeId, n: po.masterList })).masterLists.nodes[0];
      const r2 = await gql(`mutation($s: String!, $i: AddToPurchaseOrderFromMasterListInput!) { addToPurchaseOrderFromMasterList(storeId: $s, input: $i) { __typename } }`, { s: storeId, i: { purchaseOrderId: poId, masterListId: ml.id } });
      if (r2.addToPurchaseOrderFromMasterList.__typename !== 'PurchaseOrderLineConnector') fail(r2, `master list on ${po.ref}`);
    }
    for (const l of po.lines) {
      const lr = await gql(`mutation($s: String!, $i: InsertPurchaseOrderLineInput!) { insertPurchaseOrderLine(storeId: $s, input: $i) { __typename } }`,
        { s: storeId, i: { id: crypto.randomUUID(), purchaseOrderId: poId, itemIdOrCode: l.item, requestedPackSize: l.packSize, requestedNumberOfUnits: l.units, pricePerPackBeforeDiscount: l.price, pricePerPackAfterDiscount: l.price } });
      if (lr.insertPurchaseOrderLine.__typename !== 'IdResponse') fail(lr, `line ${l.item} on ${po.ref}`);
    }
    for (const status of po.status ?? []) await setPo({ id: poId, status }, `status ${status} on ${po.ref}`);
    if (po.upload) await uploadFile('purchase_order', poId, { name: po.upload, type: 'application/pdf' });
    console.log(`made  ${po.ref ?? po.label}: purchase order (${po.masterList ? `from master list ${po.masterList}` : `${po.lines.length} lines`}${po.status ? `, ${po.status.at(-1)}` : ', New'})`);
  }
}

// --- Supplier returns -------------------------------------------------------
// Stock received from Banner Pharmacaps on docs-in-po-first (batches *-A) and
// the docs inbound shipments, going back to that supplier.
const SUPPLIER_RETURNS = [
  { ref: 'docs-sr-new', lines: [
    { item: '047288', batch: 'BPN2311-A', packs: 2, reason: 'Damaged in transit', note: 'Vials cracked' },
    { item: '042304', batch: 'CLX2402-A', packs: 1, reason: 'Wrong item supplied' },
  ] },
  { ref: 'docs-sr-picked', status: ['PICKED'], lines: [{ item: '031661', batch: 'CPT2406', packs: 1, reason: 'Over-supplied' }] },
  { ref: 'docs-sr-shipped', status: ['PICKED', 'SHIPPED'], lines: [{ item: '047288', batch: 'BPN2311', packs: 1, reason: 'Expired on arrival' }] },
  // No reference and no lines, as a return looks when just created. The
  // cleanup above deletes it on a rerun, so it is made again each time.
  { ref: null, label: 'empty supplier return', lines: [] },
];
{
  const srByRef = async (ref) => (await gql(`query($s: String!, $r: String!) { invoices(storeId: $s, filter: { type: { equalTo: SUPPLIER_RETURN }, theirReference: { equalTo: $r } }) { ... on InvoiceConnector { nodes { invoiceNumber } } } }`, { s: storeId, r: ref })).invoices.nodes[0];
  const stock = (await gql(`query($s: String!) { stockLines(storeId: $s, page: { first: 500 }, filter: { isAvailable: true }) { ... on StockLineConnector { nodes { id batch availableNumberOfPacks item { code } } } } }`, { s: storeId })).stockLines.nodes;
  for (const sr of SUPPLIER_RETURNS) {
    const found = sr.ref && (await srByRef(sr.ref));
    if (found) { console.log(`skip  ${sr.ref}: supplier return #${found.invoiceNumber} exists`); continue; }
    const id = crypto.randomUUID();
    const lines = sr.lines.map((l) => {
      const sl = stock.find((s) => s.item.code === l.item && s.batch === l.batch && s.availableNumberOfPacks >= l.packs);
      if (!sl) throw new Error(`${sr.ref}: no available ${l.item} batch ${l.batch} at GRY`);
      return { id: crypto.randomUUID(), stockLineId: sl.id, numberOfPacksToReturn: l.packs, reasonId: returnReasonId(l.reason), note: l.note };
    });
    const c = await gql(`mutation($s: String!, $i: SupplierReturnInput!) { insertSupplierReturn(storeId: $s, input: $i) { __typename } }`,
      { s: storeId, i: { id, supplierId: await supplierIdAt(storeId, INBOUND_SUPPLIER), theirReference: sr.ref, supplierReturnLines: lines } });
    ok(c.insertSupplierReturn, 'InvoiceNode', `create ${sr.ref}`);
    for (const status of sr.status ?? []) {
      const u = await gql(`mutation($s: String!, $i: UpdateSupplierReturnInput!) { updateSupplierReturn(storeId: $s, input: $i) { __typename } }`, { s: storeId, i: { id, status } });
      ok(u.updateSupplierReturn, 'InvoiceNode', `${sr.ref} ${status}`);
    }
    console.log(`made  ${sr.ref ?? sr.label}: supplier return to ${INBOUND_SUPPLIER} (${lines.length} lines${sr.status ? `, ${sr.status.at(-1)}` : ''})`);
  }
}


// --- R&R forms -------------------------------------------------------------
// R&R forms only show in a store with the program module on, which GRY is not:
// FEAT has it. FEAT is in the District Store and Health Centre programs
// (schedule "sched", monthly periods p1..p6 in 2025), supplier General Warehouse.
// District Store: p1 Finalised and p2 Draft (the detail shots, and the "previous
// form not finalised" error when a new District Store form is started).
// Health Centre: p1 Finalised, made last, so the New window pre-fills with it.
{
  const FEAT = await storeIdFor('FEAT');
  const RNR = [
    { program: 'District Store', period: 0, finalise: true },
    { program: 'District Store', period: 1 },
    { program: 'Health Centre', period: 0, finalise: true },
  ];
  const forms = (await gql(`query($s: String!) { rAndRForms(storeId: $s) { ... on RnRFormConnector { nodes { id programName periodName } } } }`, { s: FEAT })).rAndRForms.nodes;
  for (const f of RNR) {
    const program = (await gql(`query($s: String!, $n: String!) { programs(storeId: $s, filter: { name: { equalTo: $n } }) { ... on ProgramConnector { nodes { id name } } } }`, { s: FEAT, n: f.program })).programs.nodes[0];
    if (!program) throw new Error(`FEAT has no program ${f.program}`);
    const periods = (await gql(`query($s: String!, $p: String!) { schedulesWithPeriodsByProgram(storeId: $s, programId: $p) { ... on PeriodSchedulesConnector { nodes { periods { id period { id name startDate } } } } } }`, { s: FEAT, p: program.id }))
      .schedulesWithPeriodsByProgram.nodes[0].periods.map((x) => x.period).sort((a, b) => a.startDate.localeCompare(b.startDate));
    const period = periods[f.period];
    if (forms.some((x) => x.programName === program.name && x.periodName === period.name)) { console.log(`skip  R&R form ${f.program} ${period.name}: exists`); continue; }
    const id = crypto.randomUUID();
    const r = await gql(`mutation($s: String!, $i: InsertRnRFormInput!) { insertRnrForm(storeId: $s, input: $i) { __typename } }`,
      { s: FEAT, i: { id, supplierId: await supplierIdAt(FEAT, 'General Warehouse'), programId: program.id, periodId: period.id } });
    ok(r.insertRnrForm, 'RnRFormNode', `R&R form ${f.program} ${period.name}`);
    if (f.finalise) {
      const fr = await gql(`mutation($s: String!, $i: FinaliseRnRFormInput!) { finaliseRnrForm(storeId: $s, input: $i) { __typename } }`, { s: FEAT, i: { id } });
      ok(fr.finaliseRnrForm, 'RnRFormNode', `finalise R&R form ${f.program} ${period.name}`);
    }
    console.log(`made  R&R form at FEAT: ${f.program}, ${period.name}, ${f.finalise ? 'Finalised' : 'Draft'}`);
  }
}

// ===========================================================================
// Programs: patient programs, encounters and contact tracing at ENC, the
// vaccination card at EVAX. The e2e datafile holds the nouns (README rows for
// ENC and EVAX): the clinics (dispensaries with the program module on), the
// programs with their enrolment and encounter registries on the permissive
// `e2e_schema_imm_open` schema, and Admin's document permissions in their
// contexts. This makes the verbs, as the e2e helpers do (frontend/e2e/helpers/
// encounters.ts, vaccinationCard.ts), with realistic names. Patients carry
// DOCS-PAT-05..11 codes; enrolments a docs program enrolment id (HIV-0142 ...) and a status log;
// an encounter is found by its patient, type and status.
//
// Programs sync from legacy mSupply, so no API renames them: tools/overlay.json
// patches the names shown (HIV Care, Family Planning, Routine Immunisation, the
// stores Riverside Clinic (ENC) and Hillside Health Centre (EVAX)). Everything
// here keys on ids, codes and document types, never on those names.
{
  const ENC = 'e2e_enc_store';
  const EVAX = await storeIdFor('EVAX');
  if (!EVAX) throw new Error('no store EVAX');
  const SCHEMA = 'e2e_schema_imm_open';
  const daysAgoIso = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
  const localDay = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const patientAt = async (sid, p) => {
    const found = (await gql(`query($s: String!, $c: String!) { patients(storeId: $s, filter: { code: { equalTo: $c } }) { ... on PatientConnector { nodes { id } } } }`, { s: sid, c: p.code })).patients.nodes[0];
    if (found) { console.log(`skip  patient ${p.code} exists`); return found.id; }
    const id = crypto.randomUUID();
    const r = await gql(`mutation($s: String!, $i: InsertPatientInput!) { insertPatient(storeId: $s, input: $i) { __typename } }`, { s: sid, i: { id, ...p } });
    if (r.insertPatient.__typename !== 'PatientNode') fail(r, `patient ${p.code}`);
    console.log(`made  patient ${p.code} ${p.firstName} ${p.lastName}`);
    return id;
  };
  const clinicianAt = async (sid, c) => {
    const find = async () => (await gql(`query($s: String!) { clinicians(storeId: $s, page: { first: 1000 }) { ... on ClinicianConnector { nodes { id code } } } }`, { s: sid })).clinicians.nodes.find((x) => x.code === c.code)?.id;
    const have = await find();
    if (have) { console.log(`skip  clinician ${c.code} exists`); return have; }
    const r = await gql(`mutation($s: String!, $i: InsertClinicianInput!) { insertClinician(storeId: $s, input: $i) { __typename } }`, { s: sid, i: { id: crypto.randomUUID(), ...c } });
    const made = await find();
    if (!made) fail(r, `clinician ${c.code}`);
    console.log(`made  clinician ${c.code} ${c.firstName} ${c.lastName}`);
    return made;
  };
  // Who the documents were entered by: the encounter's "Entered by" reads its
  // data's createdBy, which the client fills with the logged-in user.
  const me = (await gql(`{ me { ... on UserNode { userId username } } }`)).me;
  const createdBy = { id: me.userId, username: me.username };
  /** A record made before a field was added to its seed data gets the missing
   * fields as a new document version (the update takes the current version
   * as parent), so a rerun brings older stacks up to date. */
  const missing = (have, data) => Object.fromEntries(Object.entries(data).filter(([k]) => !(k in (have ?? {}))));
  const enrol = async (sid, patientId, type, data, label) => {
    const have = (await gql(`query($s: String!, $p: String!, $t: String!) { programEnrolments(storeId: $s, filter: { patientId: { equalTo: $p }, type: { equalTo: $t } }) { ... on ProgramEnrolmentConnector { nodes { id document { id data } } } } }`, { s: sid, p: patientId, t: type })).programEnrolments.nodes[0];
    if (have) {
      const add = missing(have.document.data, data);
      if (!Object.keys(add).length) { console.log(`skip  enrolment ${label} exists`); return have.id; }
      const u = await gql(`mutation($s: String!, $i: UpdateProgramEnrolmentInput!) { updateProgramEnrolment(storeId: $s, input: $i) { __typename } }`,
        { s: sid, i: { type, patientId, schemaId: SCHEMA, parent: have.document.id, data: { ...have.document.data, ...add } } });
      ok(u.updateProgramEnrolment, 'ProgramEnrolmentNode', `update enrolment ${label}`);
      console.log(`made  enrolment ${label}: added ${Object.keys(add).join(', ')}`);
      return have.id;
    }
    const r = await gql(`mutation($s: String!, $i: InsertProgramEnrolmentInput!) { insertProgramEnrolment(storeId: $s, input: $i) { __typename ... on ProgramEnrolmentNode { id } } }`,
      { s: sid, i: { type, patientId, schemaId: SCHEMA, data } });
    ok(r.insertProgramEnrolment, 'ProgramEnrolmentNode', `enrolment ${label}`);
    console.log(`made  enrolment ${label}`);
    return r.insertProgramEnrolment.id;
  };
  /** One encounter per patient, type and status. */
  const encounter = async (sid, patientId, type, status, data, label) => {
    data = { createdBy, ...data };
    const have = (await gql(`query($s: String!, $p: String!, $t: String!, $st: EncounterNodeStatus!) { encounters(storeId: $s, filter: { patientId: { equalTo: $p }, type: { equalTo: $t }, status: { equalTo: $st } }) { ... on EncounterConnector { nodes { id document { id data } } } } }`,
      { s: sid, p: patientId, t: type, st: status })).encounters.nodes[0];
    if (have) {
      const add = missing(have.document.data, data);
      if (!Object.keys(add).length) { console.log(`skip  encounter ${label} exists`); return have.id; }
      const u = await gql(`mutation($s: String!, $i: UpdateEncounterInput!) { updateEncounter(storeId: $s, input: $i) { __typename } }`,
        { s: sid, i: { type, schemaId: SCHEMA, parent: have.document.id, data: { ...have.document.data, ...add } } });
      ok(u.updateEncounter, 'EncounterNode', `update encounter ${label}`);
      console.log(`made  encounter ${label}: added ${Object.keys(add).join(', ')}`);
      return have.id;
    }
    const r = await gql(`mutation($s: String!, $i: InsertEncounterInput!) { insertEncounter(storeId: $s, input: $i) { __typename ... on EncounterNode { id } } }`,
      { s: sid, i: { type, patientId, schemaId: SCHEMA, data: { createdDatetime: new Date().toISOString(), status, ...data } } });
    ok(r.insertEncounter, 'EncounterNode', `encounter ${label}`);
    console.log(`made  encounter ${label}`);
    return r.insertEncounter.id;
  };

  // --- ENC: HIV care and family planning ------------------------------------
  const HIV = { enrolment: 'E2EEncHivEnrolment', encounter: 'E2EEncHivEncounter' };
  const FP = { enrolment: 'E2EEncFpEnrolment', encounter: 'E2EEncFpEncounter' };
  const GRACE = { code: 'DOCS-PAT-05', firstName: 'Grace', lastName: 'Mwangi', gender: 'FEMALE', dateOfBirth: '1988-07-09', phone: '0722 555 014' };
  const grace = await patientAt(ENC, GRACE);
  const samuel = await patientAt(ENC, { code: 'DOCS-PAT-06', firstName: 'Samuel', lastName: 'Banda', gender: 'MALE', dateOfBirth: '1979-02-17' });
  await patientAt(ENC, { code: 'DOCS-PAT-07', firstName: 'Aroha', lastName: 'Ngata', gender: 'FEMALE', dateOfBirth: '1995-10-03' });
  const peter = await patientAt(ENC, { code: 'DOCS-PAT-08', firstName: 'Peter', lastName: 'Mwangi', gender: 'MALE', dateOfBirth: '1986-05-22' });
  const encClinician = await clinicianAt(ENC, { code: 'DOCS-CLIN-ENC', initials: 'JK', firstName: 'Joseph', lastName: 'Kariuki' });
  // Two edits to Grace's details, so her Log tab has more than "Created". The
  // update replaces every field, so each sends the whole patient.
  {
    const p = (await gql(`query($s: String!, $c: String!) { patients(storeId: $s, filter: { code: { equalTo: $c } }) { ... on PatientConnector { nodes { address1 } } } }`, { s: ENC, c: 'DOCS-PAT-05' })).patients.nodes[0];
    if (p.address1) console.log('skip  patient DOCS-PAT-05 edits exist');
    else {
      for (const change of [{ phone: '0722 555 019' }, { phone: '0722 555 019', address1: '14 Kenyatta Road, Riverside' }]) {
        const r = await gql(`mutation($s: String!, $i: UpdatePatientInput!) { updatePatient(storeId: $s, input: $i) { __typename } }`, { s: ENC, i: { id: grace, ...GRACE, ...change } });
        if (r.updatePatient.__typename !== 'PatientNode') fail(r, 'edit DOCS-PAT-05');
      }
      console.log('made  patient DOCS-PAT-05 edits (phone, then address)');
    }
  }

  await enrol(ENC, grace, HIV.enrolment, { enrolmentDatetime: daysAgoIso(400), status: 'ACTIVE', programEnrolmentId: 'HIV-0142', statusLog: [{ status: 'Active', datetime: daysAgoIso(400) }] }, 'DOCS-PAT-05 HIV Care (HIV-0142)');
  await enrol(ENC, grace, FP.enrolment, { enrolmentDatetime: daysAgoIso(150), status: 'ACTIVE', programEnrolmentId: 'FP-0388', statusLog: [{ status: 'Active', datetime: daysAgoIso(150) }] }, 'DOCS-PAT-05 Family Planning (FP-0388)');
  await enrol(ENC, samuel, HIV.enrolment, { enrolmentDatetime: daysAgoIso(900), status: 'ACTIVE', programEnrolmentId: 'HIV-0057', statusLog: [{ status: 'Transferred in', datetime: daysAgoIso(900) }, { status: 'Active', datetime: daysAgoIso(880), comment: 'Stable on first-line treatment' }] }, 'DOCS-PAT-06 HIV Care (HIV-0057)');
  // The HIV visit's rules (registry e2e_enc_reg_E2EEncHivEncounter) turn this
  // data into program events: a viral load test without a result is "Pending
  // VL Results" on the encounter, counselling is "Counselling done" on the
  // enrolment, and the end of supply schedules "Missed appointment" (then
  // Early LTFU, LTFU) on the enrolment from 28 days ahead.
  await encounter(ENC, grace, HIV.encounter, 'VISITED', {
    startDatetime: daysAgoIso(28), endDatetime: daysAgoIso(28), clinician: { id: encClinician },
    regimen: 'TDF/3TC/DTG', viralLoad: { tested: true }, counselling: true, endOfSupply: daysAgoIso(-28),
  }, 'DOCS-PAT-05 HIV visit, Visited 28 days ago');
  await encounter(ENC, grace, HIV.encounter, 'PENDING', { startDatetime: daysAgoIso(-28), clinician: { id: encClinician } }, 'DOCS-PAT-05 HIV visit, Pending in 28 days');
  await encounter(ENC, samuel, HIV.encounter, 'VISITED', {
    startDatetime: daysAgoIso(10), endDatetime: daysAgoIso(10), clinician: { id: encClinician },
    regimen: 'TDF/3TC/EFV', viralLoad: { tested: true, result: 'Suppressed' },
  }, 'DOCS-PAT-06 HIV visit, Visited 10 days ago');

  // Contact tracing: no contact-trace registry in the datafile, so one is added
  // in the HIV program's context (central data, fixed id; the docs stack is a
  // central server). The new web client has no contact-tracing tab yet, so
  // nothing shows these; they are for the API and a later tab.
  const CT_TYPE = 'DocsHivContactTrace';
  const reg = (await gql(`query($s: String!) { documentRegistries(storeId: $s, filter: { id: { equalTo: "docs_enc_reg_contact_trace" } }) { ... on DocumentRegistryConnector { nodes { id } } } }`, { s: ENC })).documentRegistries.nodes[0];
  if (reg) console.log('skip  contact trace registry exists');
  else {
    const r = await gql(`mutation($i: InsertDocumentRegistryInput!) { insertDocumentRegistry(input: $i) { __typename } }`,
      { i: { id: 'docs_enc_reg_contact_trace', documentType: CT_TYPE, contextId: 'e2e_enc_hiv', category: 'CONTACT_TRACE', name: 'HIV Contact Tracing', formSchemaId: SCHEMA } });
    ok(r.insertDocumentRegistry, 'DocumentRegistryNode', 'contact trace registry');
    console.log('made  contact trace registry HIV Contact Tracing (e2e_enc_hiv)');
  }
  const traces = (await gql(`query($s: String!, $p: String!) { contactTraces(storeId: $s, filter: { patientId: { equalTo: $p } }) { ... on ContactTraceConnector { nodes { contactTraceId } } } }`, { s: ENC, p: grace })).contactTraces.nodes.map((n) => n.contactTraceId);
  for (const ct of [
    { contactTraceId: 'CT-0142-1', contact: { id: peter, firstName: 'Peter', lastName: 'Mwangi', gender: 'MALE', relationship: 'Partner' }, label: 'linked to DOCS-PAT-08' },
    { contactTraceId: 'CT-0142-2', contact: { firstName: 'Ruth', lastName: 'Achieng', gender: 'FEMALE', dateOfBirth: '1991-04-12', relationship: 'Sister' }, label: 'not linked to a patient' },
  ]) {
    if (traces.includes(ct.contactTraceId)) { console.log(`skip  contact trace ${ct.contactTraceId} exists`); continue; }
    const r = await gql(`mutation($s: String!, $i: InsertContactTraceInput!) { insertContactTrace(storeId: $s, input: $i) { __typename } }`,
      { s: ENC, i: { patientId: grace, type: CT_TYPE, schemaId: SCHEMA, data: { datetime: daysAgoIso(28), contactTraceId: ct.contactTraceId, contact: ct.contact, location: { storeId: ENC } } } });
    ok(r.insertContactTrace, 'ContactTraceNode', `contact trace ${ct.contactTraceId}`);
    console.log(`made  contact trace ${ct.contactTraceId} on DOCS-PAT-05 (${ct.label})`);
  }

  // --- EVAX: the vaccination card --------------------------------------------
  // Courses of the `e2e_vax_card` program (installation-wide, fixed ids), as the
  // vaccination card suite arranges them but with real names; BCG and Measles
  // Rubella vaccines are the overlay's items, DPT the e2e data's. Each course
  // targets a demographic (Manage > Indicators & demographics); DPT counts in
  // GAPS calculations and has a wastage override at EVAX.
  const PROGRAM = 'e2e_vax_card';
  const demographics = (await gql(`query($s: String!) { demographicIndicators(storeId: $s) { ... on DemographicIndicatorConnector { nodes { id name baseYear basePopulation } } } }`, { s: EVAX })).demographicIndicators.nodes;
  const general = demographics.find((d) => d.id === 'generalRow');
  if (general && !general.basePopulation) {
    const r = await gql(`mutation($i: UpdateDemographicIndicatorInput!) { centralServer { demographic { updateDemographicIndicator(input: $i) { __typename } } } }`, { i: { id: 'generalRow', basePopulation: 500000 } });
    ok(r.centralServer.demographic.updateDemographicIndicator, 'DemographicIndicatorNode', 'General Population base population');
    console.log('made  demographic General Population: base population 500,000');
  }
  for (const d of [
    { id: 'docs-demo-newborns', name: 'Newborns', populationPercentage: 3.6 },
    { id: 'docs-demo-under-1', name: 'Children under 1', populationPercentage: 3.4 },
  ]) {
    if (demographics.some((x) => x.id === d.id)) { console.log(`skip  demographic ${d.name} exists`); continue; }
    const r = await gql(`mutation($i: InsertDemographicIndicatorInput!) { centralServer { demographic { insertDemographicIndicator(input: $i) { __typename } } } }`,
      { i: { ...d, baseYear: general?.baseYear ?? new Date().getFullYear(), basePopulation: 500000 } });
    ok(r.centralServer.demographic.insertDemographicIndicator, 'DemographicIndicatorNode', `demographic ${d.name}`);
    console.log(`made  demographic ${d.name} (${d.populationPercentage}%)`);
  }
  // An indicator's demographic is made with it, under its own id: courses
  // take the demographic's, found by name.
  const demographicIds = new Map((await gql(`query($s: String!) { demographics(storeId: $s) { ... on DemographicConnector { nodes { id name } } } }`, { s: EVAX })).demographics.nodes.map((d) => [d.name, d.id]));
  const demographicId = (name) => demographicIds.get(name) ?? fail({ name }, 'no demographic');
  const COURSES = [
    { id: 'docs-vc-bcg', name: 'BCG', canSkipDose: false, demographicId: demographicId('Newborns'), items: ['docs_item_bcg_vaccine'], doses: [
      { id: 'docs-vc-bcg-1', label: 'BCG', minAge: 0, maxAge: 1, minIntervalDays: 0, customAgeLabel: 'At birth' },
    ] },
    { id: 'docs-vc-dpt', name: 'DPT', canSkipDose: false, demographicId: demographicId('Children under 1'), useInGapsCalculations: true, items: ['7DD04E0B8C4B4418A99A728F359FF967'],
      storeConfigs: [{ id: 'docs-vc-dpt-evax', storeId: EVAX, wastageRate: { value: 5 } }], doses: [
      { id: 'docs-vc-dpt-1', label: 'DPT 1', minAge: 1.5, maxAge: 3, minIntervalDays: 28 },
      { id: 'docs-vc-dpt-2', label: 'DPT 2', minAge: 2.5, maxAge: 4, minIntervalDays: 28 },
      { id: 'docs-vc-dpt-3', label: 'DPT 3', minAge: 3.5, maxAge: 6, minIntervalDays: 0 },
    ] },
    { id: 'docs-vc-mr', name: 'Measles Rubella', canSkipDose: true, demographicId: demographicId('Children under 1'), items: ['docs_item_mr_vaccine'], doses: [
      { id: 'docs-vc-mr-1', label: 'MR 1', minAge: 9, maxAge: 12, minIntervalDays: 180 },
      { id: 'docs-vc-mr-2', label: 'MR 2', minAge: 15, maxAge: 18, minIntervalDays: 0 },
    ] },
  ];
  for (const c of COURSES) {
    const body = {
      id: c.id, name: c.name, demographicId: c.demographicId, coverageRate: 90, wastageRate: 10, useInGapsCalculations: !!c.useInGapsCalculations,
      canSkipDose: c.canSkipDose, storeConfigs: c.storeConfigs ?? [],
      vaccineItems: c.items.map((itemId, i) => ({ id: `${c.id}-i${i + 1}`, itemId })),
      doses: c.doses.map((d) => ({ customAgeLabel: '', ...d })),
    };
    const have = (await gql(`query($id: String!) { vaccineCourses(filter: { id: { equalTo: $id } }) { ... on VaccineCourseConnector { nodes { id demographicId useInGapsCalculations storeConfigs { storeId wastageRate } } } } }`, { id: c.id })).vaccineCourses.nodes[0];
    if (have) {
      const same = have.demographicId === body.demographicId && have.useInGapsCalculations === body.useInGapsCalculations
        && (c.storeConfigs ?? []).every((sc) => have.storeConfigs.some((x) => x.storeId === sc.storeId && x.wastageRate === sc.wastageRate.value));
      if (same) { console.log(`skip  vaccine course ${c.name} exists`); continue; }
      const r = await gql(`mutation($s: String!, $i: UpdateVaccineCourseInput!) { centralServer { vaccineCourse { updateVaccineCourse(storeId: $s, input: $i) { __typename ... on UpdateVaccineCourseError { error { description } } } } } }`, { s: EVAX, i: body });
      ok(r.centralServer.vaccineCourse.updateVaccineCourse, 'VaccineCourseNode', `update vaccine course ${c.name}`);
      console.log(`made  vaccine course ${c.name}: demographic, GAPS and store settings updated`);
      continue;
    }
    const r = await gql(`mutation($s: String!, $i: InsertVaccineCourseInput!) { centralServer { vaccineCourse { insertVaccineCourse(storeId: $s, input: $i) { __typename ... on InsertVaccineCourseError { error { description } } } } } }`,
      { s: EVAX, i: { ...body, programId: PROGRAM } });
    ok(r.centralServer.vaccineCourse.insertVaccineCourse, 'VaccineCourseNode', `vaccine course ${c.name}`);
    console.log(`made  vaccine course ${c.name} (${c.doses.length} doses) in e2e_vax_card`);
  }
  const evaxClinician = await clinicianAt(EVAX, { code: 'DOCS-CLIN-EVAX', initials: 'FB', firstName: 'Fatima', lastName: 'Bello' });
  // DPT batches the given doses are issued from (each issue is a prescription);
  // two, so the dose editor's batch list offers a choice.
  const DPT = '7DD04E0B8C4B4418A99A728F359FF967';
  const dptLines = async () => (await gql(`query($s: String!, $i: String!) { stockLines(storeId: $s, filter: { itemId: { equalTo: $i } }) { ... on StockLineConnector { nodes { id batch } } } }`, { s: EVAX, i: DPT })).stockLines.nodes;
  const dptBatch = {};
  for (const b of [{ batch: 'DPT2611', packs: 20, expiry: 330 }, { batch: 'DPT2702', packs: 30, expiry: 450 }]) {
    let line = (await dptLines()).find((l) => l.batch === b.batch);
    if (line) console.log(`skip  stock line ${b.batch} at EVAX: exists`);
    else {
      const r = await gql(`mutation($s: String!, $i: InsertStockLineInput!) { insertStockLine(storeId: $s, input: $i) { __typename ... on InsertStockLineError { error { description } } } }`, {
        s: EVAX,
        i: { id: crypto.randomUUID(), itemId: DPT, batch: b.batch, packSize: 10, numberOfPacks: b.packs, expiryDate: localDay(b.expiry), costPricePerPack: 12, sellPricePerPack: 12, onHold: false, reasonOptionId: await reasonId('POSITIVE_INVENTORY_ADJUSTMENT') },
      });
      ok(r.insertStockLine, 'StockLineNode', `stock line ${b.batch} at EVAX`);
      line = (await dptLines()).find((l) => l.batch === b.batch);
      console.log(`made  stock line ${b.batch} at EVAX (${b.packs} x 10)`);
    }
    dptBatch[b.batch] = line.id;
  }

  // Amara (about 3 months old): BCG at birth elsewhere, DPT 1 given here from
  // DPT2611, DPT 2 not given (out of stock); DPT 3 and Measles still to come.
  // Her BCG is recorded here, then moved to GRY by tools/programs.sql (no
  // mutation records a dose for another store), so the card shows it as
  // recorded by another store.
  // Noah (about 7 weeks old): enrolled, nothing recorded.
  // Mateo (about 2 months old): only DPT 1, given today from DPT2702 - the
  // latest dose of its course, so it can be edited, reverted and its
  // transaction updated.
  const CHILDREN = [
    { patient: { code: 'DOCS-PAT-09', firstName: 'Amara', lastName: 'Diallo', gender: 'FEMALE', dateOfBirth: localDay(-100) }, enrolmentId: 'EPI-2025-0311', vaccinations: [
      { dose: 'docs-vc-bcg-1', given: true, vaccinationDate: localDay(-99), facilityFreeText: 'Central District Hospital', comment: 'Given at birth before discharge' },
      { dose: 'docs-vc-dpt-1', given: true, vaccinationDate: localDay(-54), facilityNameId: 'e2e_vax_store_name', clinicianId: evaxClinician, itemId: DPT, stockLineId: dptBatch.DPT2611, batch: 'DPT2611' },
      { dose: 'docs-vc-dpt-2', given: false, vaccinationDate: localDay(-23), facilityNameId: 'e2e_vax_store_name', notGivenReason: 'OUT_OF_STOCK', comment: 'Asked to come back next week' },
    ] },
    { patient: { code: 'DOCS-PAT-10', firstName: 'Noah', lastName: 'Tuilagi', gender: 'MALE', dateOfBirth: localDay(-50) }, enrolmentId: 'EPI-2025-0347', vaccinations: [] },
    { patient: { code: 'DOCS-PAT-11', firstName: 'Mateo', lastName: 'Fernandes', gender: 'MALE', dateOfBirth: localDay(-60) }, enrolmentId: 'EPI-2025-0352', vaccinations: [
      { dose: 'docs-vc-dpt-1', given: true, vaccinationDate: localDay(0), facilityNameId: 'e2e_vax_store_name', clinicianId: evaxClinician, itemId: DPT, stockLineId: dptBatch.DPT2702, batch: 'DPT2702' },
    ] },
  ];
  for (const ch of CHILDREN) {
    const pid = await patientAt(EVAX, ch.patient);
    const label = `${ch.patient.code} e2e_vax_card (${ch.enrolmentId})`;
    const enrolmentId = await enrol(EVAX, pid, 'E2EVaxCardEnrolment', { enrolmentDatetime: daysAgoIso(1), status: 'ACTIVE', programEnrolmentId: ch.enrolmentId, statusLog: [{ status: 'Active', datetime: daysAgoIso(1) }] }, label);
    const encounterId = await encounter(EVAX, pid, 'E2EVaxCardEncounter', 'PENDING', { startDatetime: new Date().toISOString(), clinician: { id: evaxClinician } }, `${ch.patient.code} vaccination visit, Pending today`);
    const card = (await gql(`query($s: String!, $id: String!) { vaccinationCard(storeId: $s, programEnrolmentId: $id) { __typename ... on VaccinationCardNode { items { vaccineCourseDoseId vaccinationId } } } }`, { s: EVAX, id: enrolmentId })).vaccinationCard;
    if (card.__typename !== 'VaccinationCardNode') fail(card, `vaccination card ${ch.patient.code}`);
    for (const v of ch.vaccinations) {
      const { dose, batch, ...rest } = v;
      const existing = card.items.find((i) => i.vaccineCourseDoseId === dose)?.vaccinationId;
      if (existing) {
        // A facility added to the seed after the dose was recorded.
        const rec = (await gql(`query($s: String!, $id: String!) { vaccination(storeId: $s, id: $id) { facilityNameId } }`, { s: EVAX, id: existing })).vaccination;
        if (v.facilityNameId && rec?.facilityNameId !== v.facilityNameId) {
          const u = await gql(`mutation($s: String!, $i: UpdateVaccinationInput!) { updateVaccination(storeId: $s, input: $i) { __typename } }`, { s: EVAX, i: { id: existing, facilityNameId: { value: v.facilityNameId } } });
          ok(u.updateVaccination, 'VaccinationNode', `facility on ${dose} for ${ch.patient.code}`);
          console.log(`made  vaccination ${dose} on ${ch.patient.code}: facility set to this store`);
        } else console.log(`skip  vaccination ${dose} on ${ch.patient.code} exists`);
        continue;
      }
      const r = await gql(`mutation($s: String!, $i: InsertVaccinationInput!) { insertVaccination(storeId: $s, input: $i) { __typename } }`,
        { s: EVAX, i: { id: crypto.randomUUID(), encounterId, vaccineCourseDoseId: dose, ...rest } });
      ok(r.insertVaccination, 'VaccinationNode', `vaccination ${dose} on ${ch.patient.code}`);
      console.log(`made  vaccination ${dose} on ${ch.patient.code} (${v.given ? (batch ? `given here from ${batch}` : `given at ${v.facilityFreeText}`) : `not given, ${v.notGivenReason}`})`);
    }
  }
}


// ---------------------------------------------------------------------------
// Store properties, demographics and activities (Settings > Configuration,
// the store editor's Properties tab, Manage > Indicators and demographics,
// Manage > Activities). All central data, written through the same mutations
// the client uses, with the client's fixed ids, so every call is an upsert.
{
  // --- Store properties ------------------------------------------------------
  // The GAPS property set and the supply level property, exactly as
  // Settings > Configuration's Initialise and supply level editor send them
  // (frontend/src/sections/settings/configuration/propertySets.ts: ids, keys,
  // value types, allowed values and remote_editable verbatim, English names).
  // GAPS includes the population based forecasting set, so both rows of
  // Configuration read Re-initialise afterwards.
  const levels = (values) => ({ allowedValues: values.join(','), valueType: 'STRING' });
  const avail = ['> 16 hours', '8-16 hours', '< 8 hours', 'No availability', 'Unknown'];
  const fuel = ['No availability', 'Available', 'Irregular', 'Unknown'];
  const coverage = ['High', 'Medium', 'Low', 'Unknown'];
  const NAME_PROPERTIES = [
    { id: '0ed01a18-c9ac-4b51-bb56-d5fea4f15feb', key: 'latitude', name: 'Latitude', valueType: 'FLOAT', remoteEditable: false },
    { id: '9d595b3e-2eca-4b1a-983e-77aa34b14e62', key: 'longitude', name: 'Longitude', valueType: 'FLOAT', remoteEditable: false },
    { id: '0e6fa1d3-4762-4b19-a832-1fe8a391e75b', key: 'facility_type', name: 'Facility Type', remoteEditable: false,
      ...levels(['National Vaccine Store', 'Regional Vaccine Store', 'Referral Hospital', 'Municipal Warehouse', 'Maternal Clinic']) },
    { id: '098d1c23-1257-451a-a449-500ab3907337', key: 'ownership_type', name: 'Ownership Type', remoteEditable: false,
      ...levels(['Government', 'NGO', 'Private', 'Faith-based']) },
    { id: 'c5e363fc-40c9-4m1c-b29a-76d74534b077', key: 'packaging_level', name: 'Packaging Level', remoteEditable: true,
      ...levels(['Primary (1)', 'Secondary (2)', 'Tertiary (3)']) },
    { id: '7716cecc-7d62-4f1b-93fa-a55a275079b4', key: 'population_served', name: 'Population Served', valueType: 'FLOAT', remoteEditable: true },
    { id: '4396d231-ffc2-485b-9a86-5ccafed0b6d6', key: 'buffer_stock', name: 'Stock Safety Buffer (months)', valueType: 'FLOAT', remoteEditable: false },
    { id: 'd4d252eb-40c6-491c-bd2a-65c74534b966', key: 'supply_interval', name: 'Supply Interval (Months between deliveries)', valueType: 'INTEGER', remoteEditable: false },
    { id: 'd700e86a-28c9-40a9-830c-f8a9793c63a0', key: 'electricity_availability', name: 'Electricity Availability', remoteEditable: true, ...levels(avail) },
    { id: 'cbb104cd-c5f7-4c7a-af5e-ef4ad1b428e0', key: 'solar_availability', name: 'Solar Availability', remoteEditable: true, ...levels(avail) },
    { id: '633f4741-91ad-46a6-b302-8d1979eb3be4', key: 'gas_availability', name: 'Gas Availability', remoteEditable: true, ...levels(fuel) },
    { id: 'a4338ad6-b6eb-46f0-bd8a-217f2820978d', key: 'kerosene_availability', name: 'Kerosene Availability', remoteEditable: true, ...levels(fuel) },
    { id: '86cb041d-96d3-40f1-874e-4189f4796790', key: 'penta_3', name: 'Penta-3 Coverage', remoteEditable: true, ...levels(coverage) },
    { id: '9cc3ac59-061e-4e3f-af13-d2b6d9a52dea', key: 'zero_dose', name: 'Zero Dose Coverage', remoteEditable: true, ...levels(coverage) },
    // Settings > Configuration > Supply levels (buildSupplyLevelInput).
    { id: '3285c231-ffc2-485b-9a86-5ccafed9a5c5', key: 'supply_level', name: 'Supply Level', remoteEditable: false,
      ...levels(['Regional Warehouse', 'Station 2', 'Health Facility']) },
  ].map((p) => ({ allowedValues: null, propertyId: p.key, ...p }));
  const haveProps = (await gql(`{ nameProperties { ... on NamePropertyConnector { nodes { id remoteEditable property { key allowedValues } } } } }`)).nameProperties.nodes;
  const sameProp = (p) => haveProps.some((h) => h.id === p.id && h.remoteEditable === p.remoteEditable && (h.property.allowedValues ?? null) === p.allowedValues);
  if (NAME_PROPERTIES.every(sameProp)) console.log(`skip  store properties: GAPS set and supply levels configured`);
  else {
    const r = await gql(`mutation($i: [ConfigureNamePropertyInput!]!) { centralServer { general { configureNameProperties(input: $i) { __typename } } } }`, { i: NAME_PROPERTIES });
    ok(r.centralServer.general.configureNameProperties, 'Success', 'configure name properties');
    console.log(`made  store properties: GAPS set and supply levels (${NAME_PROPERTIES.length} properties)`);
  }

  // Values on stores. GRY is a Station 2 government warehouse; EVAX is a
  // Health Facility serving 30,000 (store_population_served.png); both in use,
  // so the supply level editor shows them as "(in use)" and Regional Warehouse
  // as free. Merged into what a store already has, not replaced.
  const STORE_VALUES = {
    GRY: { supply_level: 'Station 2', facility_type: 'Municipal Warehouse', ownership_type: 'Government', population_served: 250000, buffer_stock: 3, supply_interval: 3,
      packaging_level: 'Secondary (2)', electricity_availability: '> 16 hours', solar_availability: '< 8 hours', gas_availability: 'Available', kerosene_availability: 'No availability', penta_3: 'High', zero_dose: 'Low' },
    EVAX: { supply_level: 'Health Facility', facility_type: 'Maternal Clinic', ownership_type: 'Government', population_served: 30000, buffer_stock: 2, supply_interval: 1, electricity_availability: '8-16 hours' },
  };
  for (const [code, values] of Object.entries(STORE_VALUES)) {
    const name = (await gql(`query($s: String!, $c: String!) { names(storeId: $s, filter: { code: { equalTo: $c }, isStore: true }) { ... on NameConnector { nodes { id properties } } } }`, { s: storeId, c: code })).names.nodes[0];
    if (!name) throw new Error(`no store name ${code}`);
    const have = JSON.parse(name.properties || '{}');
    if (Object.entries(values).every(([k, v]) => have[k] === v)) { console.log(`skip  store property values on ${code}`); continue; }
    const r = await gql(`mutation($s: String!, $id: String!, $p: String!) { updateNameProperties(storeId: $s, input: { id: $id, properties: $p }) { __typename ... on UpdateNamePropertiesError { error { description } } } }`,
      { s: storeId, id: name.id, p: JSON.stringify({ ...have, ...values }) });
    ok(r.updateNameProperties, 'NameNode', `store property values on ${code}`);
    console.log(`made  store property values on ${code} (${Object.keys(values).join(', ')})`);
  }

  // --- Demographics ----------------------------------------------------------
  // General population 500,000, two more indicators (Pregnant women, Children
  // under 5; add_indicator.png types 65+ into a new row, so no 65+ here) and
  // five growth rates for the base year the screen reads (2024). Every row is
  // written as the client's Save writes it: base population = the baseline,
  // projections compounded year on year to whole persons (demographics/draft.ts).
  const BASE_YEAR = 2024;
  const BASELINE = 500000;
  const RATES = { year1: 1.4, year2: 1.4, year3: 1.3, year4: 1.3, year5: 1.2 };
  const projections = (pct) => {
    let prev = Math.round((BASELINE * pct) / 100);
    const out = {};
    for (const n of [1, 2, 3, 4, 5]) out[`year${n}Projection`] = prev = Math.round(prev * (1 + RATES[`year${n}`] / 100));
    return out;
  };
  const projection = (await gql(`query($y: Int!) { demographicProjectionByBaseYear(baseYear: $y) { __typename ... on DemographicProjectionNode { id year1 year2 year3 year4 year5 } } }`, { y: BASE_YEAR })).demographicProjectionByBaseYear;
  if (projection.__typename === 'DemographicProjectionNode') {
    if (Object.entries(RATES).every(([k, v]) => projection[k] === v)) console.log('skip  demographic growth rates set');
    else {
      const r = await gql(`mutation($i: UpdateDemographicProjectionInput!) { centralServer { demographic { updateDemographicProjection(input: $i) { __typename } } } }`, { i: { id: projection.id, baseYear: BASE_YEAR, ...RATES } });
      ok(r.centralServer.demographic.updateDemographicProjection, 'DemographicProjectionNode', 'demographic growth rates');
      console.log(`made  demographic growth rates ${Object.values(RATES).join(', ')} %`);
    }
  } else {
    const r = await gql(`mutation($i: InsertDemographicProjectionInput!) { centralServer { demographic { insertDemographicProjection(input: $i) { __typename } } } }`, { i: { id: 'docs-demo-projection', baseYear: BASE_YEAR, ...RATES } });
    ok(r.centralServer.demographic.insertDemographicProjection, 'DemographicProjectionNode', 'demographic growth rates');
    console.log(`made  demographic growth rates ${Object.values(RATES).join(', ')} %`);
  }
  const indicators = async () => (await gql(`query($s: String!) { demographicIndicators(storeId: $s, page: { first: 1000 }) { ... on DemographicIndicatorConnector { nodes { id name populationPercentage basePopulation year1Projection year5Projection } } } }`, { s: storeId })).demographicIndicators.nodes;
  for (const d of [
    { id: 'docs-demo-pregnant', name: 'Pregnant women', populationPercentage: 4 },
    { id: 'docs-demo-under-5', name: 'Children under 5', populationPercentage: 14.5 },
  ]) {
    if ((await indicators()).some((x) => x.id === d.id)) { console.log(`skip  demographic ${d.name} exists`); continue; }
    const r = await gql(`mutation($i: InsertDemographicIndicatorInput!) { centralServer { demographic { insertDemographicIndicator(input: $i) { __typename } } } }`,
      { i: { ...d, baseYear: BASE_YEAR, basePopulation: BASELINE, ...projections(d.populationPercentage) } });
    ok(r.centralServer.demographic.insertDemographicIndicator, 'DemographicIndicatorNode', `demographic ${d.name}`);
    console.log(`made  demographic ${d.name} (${d.populationPercentage}%)`);
  }
  for (const row of await indicators()) {
    const pct = row.id === 'generalRow' ? 100 : row.populationPercentage;
    const figures = { basePopulation: BASELINE, ...projections(pct) };
    if (row.basePopulation === BASELINE && row.year1Projection === figures.year1Projection && row.year5Projection === figures.year5Projection) {
      console.log(`skip  demographic ${row.name}: population and projections set`);
      continue;
    }
    const r = await gql(`mutation($i: UpdateDemographicIndicatorInput!) { centralServer { demographic { updateDemographicIndicator(input: $i) { __typename } } } }`,
      { i: { id: row.id, ...figures } });
    ok(r.centralServer.demographic.updateDemographicIndicator, 'DemographicIndicatorNode', `demographic ${row.name} projections`);
    console.log(`made  demographic ${row.name}: base population ${BASELINE}, projections to ${figures.year5Projection}`);
  }

  // --- Activities (campaigns) ------------------------------------------------
  // The list otherwise holds only the e2e allocation fixtures.
  const campaigns = (await gql(`query($s: String!) { campaigns(storeId: $s, page: { first: 1000 }) { ... on CampaignConnector { nodes { id } } } }`, { s: storeId })).campaigns.nodes;
  for (const c of [
    { id: 'docs-campaign-flu', name: 'Flu vaccine', code: 'FLU-2026', kind: 'CAMPAIGN' },
    { id: 'docs-campaign-summer', name: 'Summer vaccinations', code: 'SUMVAX-2026', kind: 'CAMPAIGN' },
  ]) {
    if (campaigns.some((x) => x.id === c.id)) { console.log(`skip  activity ${c.name} exists`); continue; }
    const r = await gql(`mutation($i: UpsertCampaignInput!) { centralServer { campaign { upsertCampaign(input: $i) { __typename ... on UpsertCampaignError { error { description } } } } } }`, { i: c });
    ok(r.centralServer.campaign.upsertCampaign, 'CampaignNode', `activity ${c.name}`);
    console.log(`made  activity ${c.name} (${c.code})`);
  }
}

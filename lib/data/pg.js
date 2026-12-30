'use strict';

/**
 * Postgres backend (Neon, RDS, local…). Same interface as ./json.js.
 *
 * Records are normalised into patient / conditions / reports / bills /
 * bill_items / bill_adjustments / payments and assembled back into the nested
 * shape the templates expect. Money is integer cents throughout.
 */

const crypto = require('node:crypto');

const db = require('../db');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rand = (n) =>
  Array.from({ length: n }, () => REF_ALPHABET[crypto.randomInt(REF_ALPHABET.length)]).join('');

const newId = () => crypto.randomUUID();

const iso = (value) => (value instanceof Date ? value.toISOString() : value || null);
const nz = (value) => (value === '' || value === undefined ? null : value);

/* ------------------------------- mappers -------------------------------- */

function mapPatient(row) {
  return {
    ref: row.ref,
    first: row.first_name,
    last: row.last_name,
    dob: row.dob,
    sex: row.sex,
    phone: row.phone,
    email: row.email || '',
    address: {
      line1: row.line1 || '',
      city: row.city || '',
      state: row.state ? row.state.trim() : '',
      zip: row.zip ? row.zip.trim() : ''
    },
    insurance: {
      provider: row.insurance_provider || '',
      memberId: row.insurance_member_id || ''
    },
    allergies: row.allergies || '',
    photo: row.photo || '',
    payment: {
      name: row.pay_name || '',
      line1: row.pay_line1 || '',
      line2: row.pay_line2 || '',
      city: row.pay_city || '',
      state: row.pay_state ? row.pay_state.trim() : '',
      zip: row.pay_zip ? row.pay_zip.trim() : '',
      bankName: row.pay_bank_name || '',
      accountName: row.pay_account_name || '',
      accountNumber: row.pay_account_number || '',
      routingNumber: row.pay_routing_number || '',
      note: row.pay_note || ''
    },
    notes: row.notes || '',
    status: row.status,
    conditions: [],
    reports: [],
    bills: [],
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

const mapCondition = (row) => ({
  id: row.id,
  name: row.name,
  icd: row.icd || '',
  status: row.status,
  notedOn: row.noted_on,
  doctor: row.doctor || '',
  notes: row.notes || '',
  createdAt: iso(row.created_at)
});

const mapReport = (row) => ({
  id: row.id,
  title: row.title,
  type: row.type,
  performedOn: row.performed_on,
  doctor: row.doctor || '',
  summary: row.summary || '',
  status: row.status,
  createdAt: iso(row.created_at)
});

const mapBill = (row) => ({
  id: row.id,
  number: row.number,
  issuedOn: row.issued_on,
  dueOn: row.due_on,
  notes: row.notes || '',
  createdBy: row.created_by || '',
  createdAt: iso(row.created_at),
  items: [],
  adjustments: [],
  payments: []
});

/** Load conditions, reports and bills for a set of already-mapped patients. */
async function attachChart(patients) {
  if (!patients.length) return patients;

  const refs = patients.map((p) => p.ref);
  const byRef = new Map(patients.map((p) => [p.ref, p]));

  const [conditions, reports, bills] = await Promise.all([
    db.query(
      'select * from conditions where patient_ref = any($1) order by noted_on desc, created_at desc',
      [refs]
    ),
    db.query(
      'select * from reports where patient_ref = any($1) order by performed_on desc, created_at desc',
      [refs]
    ),
    db.query(
      'select * from bills where patient_ref = any($1) order by issued_on desc, created_at desc',
      [refs]
    )
  ]);

  for (const row of conditions.rows) byRef.get(row.patient_ref)?.conditions.push(mapCondition(row));
  for (const row of reports.rows) byRef.get(row.patient_ref)?.reports.push(mapReport(row));

  const billById = new Map();
  for (const row of bills.rows) {
    const bill = mapBill(row);
    billById.set(bill.id, bill);
    byRef.get(row.patient_ref)?.bills.push(bill);
  }

  const billIds = [...billById.keys()];
  if (billIds.length) {
    const [items, adjustments, payments] = await Promise.all([
      db.query('select * from bill_items where bill_id = any($1) order by description', [billIds]),
      db.query('select * from bill_adjustments where bill_id = any($1)', [billIds]),
      db.query('select * from payments where bill_id = any($1) order by paid_on', [billIds])
    ]);

    for (const row of items.rows) {
      billById.get(row.bill_id)?.items.push({
        id: row.id,
        desc: row.description,
        code: row.code || '',
        qty: row.qty,
        unitPrice: row.unit_price_cents
      });
    }
    for (const row of adjustments.rows) {
      billById.get(row.bill_id)?.adjustments.push({
        id: row.id,
        desc: row.description,
        amount: row.amount_cents
      });
    }
    for (const row of payments.rows) {
      billById.get(row.bill_id)?.payments.push({
        id: row.id,
        amount: row.amount_cents,
        method: row.method,
        paidOn: row.paid_on,
        reference: row.reference || '',
        recordedAt: iso(row.recorded_at)
      });
    }
  }

  return patients;
}

const hydrateOne = async (row) => {
  if (!row) return null;
  const patient = mapPatient(row);
  await attachChart([patient]);
  return patient;
};

/* ------------------------------- patients ------------------------------- */

async function listPatients() {
  const { rows } = await db.query('select * from patients order by created_at desc limit 2000');
  return attachChart(rows.map(mapPatient));
}

async function findPatient(ref) {
  const { rows } = await db.query('select * from patients where ref = $1', [
    String(ref || '').toUpperCase()
  ]);
  return rows.length ? hydrateOne(rows[0]) : null;
}

async function searchPatients(q) {
  const needle = String(q || '').trim();
  if (!needle) return listPatients();

  const like = `%${needle}%`;
  const digits = needle.replace(/\D/g, '');
  const params = [like];
  let phoneClause = '';
  if (digits) {
    params.push(`${digits}%`);
    phoneClause = ` or phone like $${params.length}`;
  }

  const { rows } = await db.query(
    `select * from patients
      where ref ilike $1
         or (first_name || ' ' || last_name) ilike $1
         or last_name ilike $1
         or first_name ilike $1${phoneClause}
      order by created_at desc
      limit 500`,
    params
  );
  return attachChart(rows.map(mapPatient));
}

async function createPatient(input) {
  const insert = `
    insert into patients
      (ref, first_name, last_name, dob, sex, phone, email, line1, city, state, zip,
       insurance_provider, insurance_member_id, allergies, photo, notes)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
    returning *`;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const ref = `PT-${rand(4)}-${rand(4)}`;
    try {
      const { rows } = await db.query(insert, [
        ref,
        input.first,
        input.last,
        input.dob,
        input.sex,
        input.phone,
        nz(input.email),
        nz(input.address?.line1),
        nz(input.address?.city),
        nz(input.address?.state),
        nz(input.address?.zip),
        nz(input.insurance?.provider),
        nz(input.insurance?.memberId),
        nz(input.allergies),
        nz(input.photo),
        nz(input.notes)
      ]);
      return hydrateOne(rows[0]);
    } catch (err) {
      if (err.code === '23505') continue; // reference collision — roll a new one
      throw err;
    }
  }
  throw new Error('Could not allocate a unique patient reference, please retry.');
}

async function setPatientStatus(ref, status) {
  const { rows } = await db.query(
    'update patients set status = $2, updated_at = now() where ref = $1 returning *',
    [String(ref).toUpperCase(), status]
  );
  return rows.length ? hydrateOne(rows[0]) : null;
}

/** Per-patient payment / remittance details. Pass an empty object to reset. */
async function setPayment(ref, payment = {}) {
  const { rows } = await db.query(
    `update patients set
       pay_name = $2, pay_line1 = $3, pay_line2 = $4, pay_city = $5, pay_state = $6,
       pay_zip = $7, pay_bank_name = $8, pay_account_name = $9,
       pay_account_number = $10, pay_routing_number = $11, pay_note = $12,
       updated_at = now()
     where ref = $1
     returning *`,
    [
      String(ref).toUpperCase(),
      nz(payment.name),
      nz(payment.line1),
      nz(payment.line2),
      nz(payment.city),
      nz(payment.state),
      nz(payment.zip),
      nz(payment.bankName),
      nz(payment.accountName),
      nz(payment.accountNumber),
      nz(payment.routingNumber),
      nz(payment.note)
    ]
  );
  return rows.length ? hydrateOne(rows[0]) : null;
}

/* ------------------------------- conditions ----------------------------- */

async function addCondition(ref, condition) {
  try {
    const { rows } = await db.query(
      `insert into conditions (patient_ref, name, icd, status, noted_on, doctor, notes)
       values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [
        String(ref).toUpperCase(),
        condition.name,
        nz(condition.icd),
        condition.status,
        condition.notedOn,
        nz(condition.doctor),
        nz(condition.notes)
      ]
    );
    if (!rows.length) return null;
  } catch (err) {
    if (err.code === '23503') return null; // unknown patient
    throw err;
  }
  await db.query('update patients set updated_at = now() where ref = $1', [String(ref).toUpperCase()]);
  return findPatient(ref);
}

async function setConditionStatus(ref, id, status) {
  if (!UUID_RE.test(String(id || ''))) return null;
  const { rowCount } = await db.query(
    'update conditions set status = $3 where id = $1 and patient_ref = $2',
    [id, String(ref).toUpperCase(), status]
  );
  if (!rowCount) return null;
  return findPatient(ref);
}

/* --------------------------------- reports ------------------------------ */

async function addReport(ref, report) {
  try {
    await db.query(
      `insert into reports (patient_ref, title, type, performed_on, doctor, summary, status)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [
        String(ref).toUpperCase(),
        report.title,
        report.type,
        report.performedOn,
        nz(report.doctor),
        nz(report.summary),
        report.status
      ]
    );
  } catch (err) {
    if (err.code === '23503') return null;
    throw err;
  }
  await db.query('update patients set updated_at = now() where ref = $1', [String(ref).toUpperCase()]);
  return findPatient(ref);
}

async function setReportStatus(ref, id, status) {
  if (!UUID_RE.test(String(id || ''))) return null;
  const { rowCount } = await db.query(
    'update reports set status = $3 where id = $1 and patient_ref = $2',
    [id, String(ref).toUpperCase(), status]
  );
  if (!rowCount) return null;
  return findPatient(ref);
}

/* --------------------------------- billing ------------------------------ */

async function nextBillNumber() {
  const { rows } = await db.query("select nextval('bill_number_seq') as n");
  return `INV-${new Date().getFullYear()}-${rows[0].n}`;
}

async function addBill(ref, bill) {
  const patientRef = String(ref).toUpperCase();

  return db.tx(async (client) => {
    const { rows } = await client.query(
      `insert into bills (patient_ref, number, issued_on, due_on, notes, created_by)
       values ($1,$2,$3,$4,$5,$6) returning id`,
      [patientRef, bill.number, bill.issuedOn, nz(bill.dueOn), nz(bill.notes), bill.createdBy || 'admin']
    );
    const billId = rows[0].id;

    for (const item of bill.items || []) {
      await client.query(
        `insert into bill_items (bill_id, description, code, qty, unit_price_cents)
         values ($1,$2,$3,$4,$5)`,
        [billId, item.desc, nz(item.code), item.qty, item.unitPrice]
      );
    }
    for (const adjustment of bill.adjustments || []) {
      await client.query(
        'insert into bill_adjustments (bill_id, description, amount_cents) values ($1,$2,$3)',
        [billId, adjustment.desc, adjustment.amount]
      );
    }
    await client.query('update patients set updated_at = now() where ref = $1', [patientRef]);
    return billId;
  }).then((billId) => (billId ? findPatient(patientRef) : null));
}

async function addPayment(ref, number, payment) {
  const patientRef = String(ref).toUpperCase();

  const billId = await db.tx(async (client) => {
    const { rows } = await client.query(
      'select id from bills where patient_ref = $1 and upper(number) = upper($2)',
      [patientRef, number]
    );
    if (!rows.length) return null;
    await client.query(
      `insert into payments (bill_id, amount_cents, method, paid_on, reference)
       values ($1,$2,$3,$4,$5)`,
      [rows[0].id, payment.amount, payment.method, payment.paidOn, nz(payment.reference)]
    );
    await client.query('update patients set updated_at = now() where ref = $1', [patientRef]);
    return rows[0].id;
  });

  return billId ? findPatient(patientRef) : null;
}

/* ------------------------------ appointments ---------------------------- */

const mapAppointment = (row) => ({
  ref: row.ref,
  patientId: row.patient_id,
  name: row.name,
  phone: row.phone,
  phoneDigits: row.phone_digits,
  email: row.email || '',
  patient: row.patient_type,
  dept: row.dept,
  deptLabel: row.dept_label,
  doctor: row.doctor,
  date: row.date,
  time: row.time,
  reason: row.reason || '',
  status: row.status,
  createdAt: iso(row.created_at)
});

async function listAppointments() {
  const { rows } = await db.query('select * from appointments order by created_at desc limit 2000');
  return rows.map(mapAppointment);
}

async function insertAppointment(record) {
  await db.query(
    `insert into appointments
       (ref, patient_id, name, phone, phone_digits, email, patient_type, dept, dept_label,
        doctor, date, time, reason, status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      record.ref,
      record.patientId,
      record.name,
      record.phone,
      record.phoneDigits || String(record.phone || '').replace(/\D/g, ''),
      nz(record.email),
      nz(record.patient),
      record.dept,
      nz(record.deptLabel),
      nz(record.doctor),
      record.date,
      record.time,
      nz(record.reason),
      record.status || 'requested'
    ]
  );
  return record;
}

async function removeAppointment(ref, patientId) {
  const { rowCount } = await db.query('delete from appointments where ref = $1 and patient_id = $2', [
    ref,
    patientId
  ]);
  return rowCount;
}

/* -------------------------------- messages ------------------------------ */

async function insertMessage(record) {
  await db.query(
    'insert into contact_messages (patient_id, name, email, subject, message) values ($1,$2,$3,$4,$5)',
    [nz(record.patientId), record.name, record.email, nz(record.subject), record.message]
  );
  return record;
}

async function listMessages() {
  const { rows } = await db.query('select * from contact_messages order by created_at desc limit 2000');
  return rows.map((row) => ({
    id: row.id,
    patientId: row.patient_id,
    name: row.name,
    email: row.email,
    subject: row.subject,
    message: row.message,
    createdAt: iso(row.created_at)
  }));
}

/* ---------------------------- payment notices --------------------------- */

const mapNotice = (row) => ({
  id: row.id,
  patientRef: row.patient_ref,
  billNumber: row.bill_number,
  amount: row.amount_cents,
  method: row.method,
  payerName: row.payer_name,
  payerPhone: row.payer_phone,
  note: row.note,
  status: row.status,
  createdAt: iso(row.created_at)
});

async function listNotices({ status, patientRef, billNumber } = {}) {
  const where = [];
  const params = [];
  if (status) {
    params.push(status);
    where.push(`status = $${params.length}`);
  }
  if (patientRef) {
    params.push(patientRef);
    where.push(`patient_ref = $${params.length}`);
  }
  if (billNumber) {
    params.push(billNumber);
    where.push(`upper(bill_number) = upper($${params.length})`);
  }
  const { rows } = await db.query(
    `select * from payment_notices ${where.length ? 'where ' + where.join(' and ') : ''}
      order by created_at desc limit 500`,
    params
  );
  return rows.map(mapNotice);
}

async function insertNotice(notice) {
  await db.query(
    `insert into payment_notices
       (patient_ref, bill_number, amount_cents, method, payer_name, payer_phone, note, status)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      notice.patientRef,
      notice.billNumber,
      notice.amount,
      nz(notice.method),
      nz(notice.payerName),
      nz(notice.payerPhone),
      nz(notice.note),
      notice.status || 'pending'
    ]
  );
  return notice;
}

async function removeNoticesForBill(patientRef, billNumber) {
  const { rowCount } = await db.query(
    "delete from payment_notices where patient_ref = $1 and upper(bill_number) = upper($2) and status = 'pending'",
    [patientRef, billNumber]
  );
  return rowCount;
}

const init = () => db.init();

module.exports = {
  kind: 'postgres',
  newId,
  init,
  listPatients,
  findPatient,
  searchPatients,
  createPatient,
  setPatientStatus,
  setPayment,
  addCondition,
  setConditionStatus,
  addReport,
  setReportStatus,
  nextBillNumber,
  addBill,
  addPayment,
  listAppointments,
  insertAppointment,
  removeAppointment,
  insertMessage,
  listMessages,
  listNotices,
  insertNotice,
  removeNoticesForBill,
  REF_ALPHABET
};

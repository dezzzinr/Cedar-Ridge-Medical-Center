'use strict';

/**
 * JSON-file backend — the zero-setup default when DATABASE_URL is absent.
 *
 * One file per collection in DATA_DIR, each read-modify-write cycle serialized
 * through a promise queue so concurrent requests can't clobber each other, and
 * every write lands via rename() so a crash can't leave half a file.
 */

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const rand = (n) =>
  Array.from({ length: n }, () => REF_ALPHABET[crypto.randomInt(REF_ALPHABET.length)]).join('');

const newId = () => crypto.randomUUID();

let queue = Promise.resolve();

function exclusive(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

function filePath(name) {
  return path.join(DATA_DIR, `${name}.json`);
}

async function readCollection(name, fallback) {
  try {
    const raw = await fs.readFile(filePath(name), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed == null ? fallback : parsed;
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    if (err instanceof SyntaxError) {
      console.error(`[json-backend] ${name}.json is corrupt, starting empty`);
      return fallback;
    }
    throw err;
  }
}

async function writeCollection(name, value) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const target = filePath(name);
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
  await fs.rename(tmp, target);
}

/* ---------------------------- document store ---------------------------- */

const emptyPatients = () => ({ patients: [], counters: { bill: 1000 } });

const readPatients = () => readCollection('patients', emptyPatients());

async function readPatientsDoc() {
  const doc = await readPatients();
  if (!doc || !Array.isArray(doc.patients)) return emptyPatients();
  doc.counters = Object.assign({ bill: 1000 }, doc.counters || {});
  return doc;
}

/** Every mutation goes through here: read, change, write, all under the lock. */
const mutatePatients = (fn) =>
  exclusive(async () => {
    const doc = await readPatientsDoc();
    const result = await fn(doc);
    await writeCollection('patients', doc);
    return result;
  });

const readPatientsOnly = (fn) =>
  exclusive(async () => {
    const doc = await readPatientsDoc();
    return fn(doc);
  });

const byRef = (doc, ref) => doc.patients.find((p) => p.ref === String(ref || '').toUpperCase()) || null;

const touch = (patient) => {
  patient.updatedAt = new Date().toISOString();
  return patient;
};

/* ------------------------------- patients ------------------------------- */

async function listPatients() {
  return readPatientsOnly((doc) => doc.patients);
}

async function findPatient(ref) {
  return readPatientsOnly((doc) => byRef(doc, ref));
}

async function searchPatients(q) {
  const needle = String(q || '').trim().toLowerCase();
  if (!needle) return listPatients();
  const digits = needle.replace(/\D/g, '');
  return readPatientsOnly((doc) =>
    doc.patients.filter(
      (p) =>
        p.ref.toLowerCase().includes(needle) ||
        `${p.first} ${p.last}`.toLowerCase().includes(needle) ||
        p.last.toLowerCase().includes(needle) ||
        (digits && String(p.phone || '').includes(digits))
    )
  );
}

async function createPatient(input) {
  return mutatePatients((doc) => {
    const taken = new Set(doc.patients.map((p) => p.ref));
    let ref;
    do {
      ref = `PT-${rand(4)}-${rand(4)}`;
    } while (taken.has(ref));

    const patient = {
      ref,
      ...input,
      status: 'active',
      conditions: [],
      reports: [],
      bills: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    doc.patients.unshift(patient);
    return patient;
  });
}

async function setPatientStatus(ref, status) {
  return mutatePatients((doc) => {
    const patient = byRef(doc, ref);
    if (!patient) return null;
    patient.status = status;
    return touch(patient);
  });
}

async function addCondition(ref, condition) {
  return mutatePatients((doc) => {
    const patient = byRef(doc, ref);
    if (!patient) return null;
    patient.conditions.unshift(condition);
    return touch(patient);
  });
}

async function setConditionStatus(ref, id, status) {
  return mutatePatients((doc) => {
    const patient = byRef(doc, ref);
    const condition = patient && patient.conditions.find((c) => c.id === id);
    if (!condition) return null;
    condition.status = status;
    return touch(patient);
  });
}

async function addReport(ref, report) {
  return mutatePatients((doc) => {
    const patient = byRef(doc, ref);
    if (!patient) return null;
    patient.reports.unshift(report);
    return touch(patient);
  });
}

async function setPayment(ref, payment = {}) {
  return mutatePatients((doc) => {
    const patient = byRef(doc, ref);
    if (!patient) return null;
    patient.payment = { ...payment };
    return touch(patient);
  });
}

async function setReportStatus(ref, id, status) {
  return mutatePatients((doc) => {
    const patient = byRef(doc, ref);
    const report = patient && patient.reports.find((r) => r.id === id);
    if (!report) return null;
    report.status = status;
    return touch(patient);
  });
}

async function nextBillNumber() {
  return mutatePatients((doc) => {
    doc.counters.bill = Number(doc.counters.bill || 1000) + 1;
    return `INV-${new Date().getFullYear()}-${doc.counters.bill}`;
  });
}

async function addBill(ref, bill) {
  return mutatePatients((doc) => {
    const patient = byRef(doc, ref);
    if (!patient) return null;
    patient.bills.unshift(bill);
    return touch(patient);
  });
}

async function addPayment(ref, number, payment) {
  return mutatePatients((doc) => {
    const patient = byRef(doc, ref);
    const bill =
      patient && patient.bills.find((b) => b.number.toUpperCase() === String(number).toUpperCase());
    if (!bill) return null;
    bill.payments.push(payment);
    return touch(patient);
  });
}

/* ----------------------------- appointments ----------------------------- */

const listAppointments = () => readCollection('appointments', []);

const insertAppointment = (record) =>
  exclusive(async () => {
    const rows = await readCollection('appointments', []);
    rows.unshift(record);
    await writeCollection('appointments', rows.slice(0, 5000));
    return record;
  });

const removeAppointment = (ref, patientId) =>
  exclusive(async () => {
    const rows = await readCollection('appointments', []);
    const keep = rows.filter((r) => !(r.ref === ref && r.patientId === patientId));
    if (keep.length !== rows.length) await writeCollection('appointments', keep);
    return rows.length - keep.length;
  });

/* -------------------------------- messages ------------------------------ */

const insertMessage = (record) =>
  exclusive(async () => {
    const rows = await readCollection('messages', []);
    rows.unshift(record);
    await writeCollection('messages', rows.slice(0, 5000));
    return record;
  });

const listMessages = () => readCollection('messages', []);

/* ---------------------------- payment notices --------------------------- */

const listNotices = ({ status, patientRef, billNumber } = {}) =>
  readCollection('paymentNotices', []).then((rows) =>
    rows.filter(
      (n) =>
        (!status || n.status === status) &&
        (!patientRef || n.patientRef === patientRef) &&
        (!billNumber || n.billNumber === billNumber)
    )
  );

const insertNotice = (notice) =>
  exclusive(async () => {
    const rows = await readCollection('paymentNotices', []);
    rows.unshift(notice);
    await writeCollection('paymentNotices', rows.slice(0, 5000));
    return notice;
  });

const removeNoticesForBill = (patientRef, billNumber) =>
  exclusive(async () => {
    const rows = await readCollection('paymentNotices', []);
    const keep = rows.filter(
      (n) =>
        !(
          n.patientRef === patientRef &&
          String(n.billNumber).toUpperCase() === String(billNumber).toUpperCase() &&
          n.status === 'pending'
        )
    );
    if (keep.length !== rows.length) await writeCollection('paymentNotices', keep);
    return rows.length - keep.length;
  });

/* --------------------------------- init -------------------------------- */

async function init() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  for (const [name, value] of [
    ['patients', emptyPatients()],
    ['appointments', []],
    ['messages', []],
    ['paymentNotices', []]
  ]) {
    try {
      await fs.access(filePath(name));
    } catch {
      await writeCollection(name, value);
    }
  }
}

module.exports = {
  kind: 'json',
  DATA_DIR,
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

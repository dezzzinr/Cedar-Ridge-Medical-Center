'use strict';

/**
 * Patient records — validation, money maths, and the public data API.
 *
 * Storage is delegated to lib/data (Postgres when DATABASE_URL is set, JSON
 * files otherwise), so the routes and templates never care which one is live.
 */

const { todayISO, normalizePhone, formatPhone, isISODate, EMAIL_RE } = require('./validate');
const data = require('./data');

const backend = data.backend;

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const REF_RE = /^PT-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const normalizeRef = (value) => String(value || '').trim().toUpperCase().replace(/\s+/g, '');

const isRef = (value) => REF_RE.test(normalizeRef(value));

const newId = () => backend.newId();

/** "135", "135.5", "$1,350.00" → 13500 / 13550 / 135000 (cents). */
function toCents(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 100);
  const cleaned = String(value == null ? '' : value).replace(/[^0-9.\-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

/** 13500 → "$135.00" */
function money(cents) {
  const value = Number(cents || 0) / 100;
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

const clean = (v, max = 400) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);

/* ------------------------------------------------------------------ *
 * Bill maths
 * ------------------------------------------------------------------ */

function billTotals(bill, today = todayISO()) {
  const items = Array.isArray(bill.items) ? bill.items : [];
  const subtotal = items.reduce((sum, it) => sum + Number(it.qty || 1) * Number(it.unitPrice || 0), 0);
  const adjustments = (Array.isArray(bill.adjustments) ? bill.adjustments : []).reduce(
    (sum, a) => sum + Number(a.amount || 0),
    0
  );
  const total = Math.max(0, subtotal - adjustments);
  const paid = (Array.isArray(bill.payments) ? bill.payments : []).reduce(
    (sum, p) => sum + Number(p.amount || 0),
    0
  );
  const balance = Math.max(0, total - paid);

  let status = 'unpaid';
  if (balance === 0 && total > 0) status = 'paid';
  else if (bill.dueOn && bill.dueOn < today) status = 'overdue';
  else if (paid > 0) status = 'partial';

  return { subtotal, adjustments, total, paid, balance, status, itemCount: items.length };
}

function patientTotals(patient, today = todayISO()) {
  return (patient.bills || []).reduce(
    (acc, bill) => {
      const t = billTotals(bill, today);
      acc.billed += t.total;
      acc.paid += t.paid;
      acc.balance += t.balance;
      if (t.balance > 0) acc.openBills += 1;
      if (t.status === 'overdue') acc.overdue += 1;
      return acc;
    },
    { billed: 0, paid: 0, balance: 0, openBills: 0, overdue: 0 }
  );
}

const STATUS_LABEL = {
  active: 'Active',
  monitoring: 'Monitoring',
  resolved: 'Resolved',
  final: 'Final',
  draft: 'Draft',
  pending: 'Pending',
  paid: 'Paid',
  partial: 'Partly paid',
  unpaid: 'Unpaid',
  overdue: 'Overdue'
};

const statusLabel = (s) => STATUS_LABEL[s] || s;

/* ------------------------------------------------------------------ *
 * Validation
 * ------------------------------------------------------------------ */

const US_STATES =
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(
    ' '
  );

function validatePatient(body = {}) {
  const errors = {};
  const first = clean(body.first, 60);
  const last = clean(body.last, 60);
  if (first.length < 1) errors.first = 'First name is required.';
  if (last.length < 1) errors.last = 'Last name is required.';

  const dob = clean(body.dob, 10);
  if (!isISODate(dob)) errors.dob = 'Enter the date of birth as YYYY-MM-DD.';
  else if (dob > todayISO()) errors.dob = 'Date of birth cannot be in the future.';
  else if (dob < '1900-01-01') errors.dob = 'Check the year of birth.';

  const sex = clean(body.sex, 20) || 'Not recorded';

  const phoneDigits = normalizePhone(body.phone);
  if (!phoneDigits) errors.phone = 'Enter a valid 10-digit US phone number.';

  const email = clean(body.email, 120);
  if (email && !EMAIL_RE.test(email)) errors.email = 'Enter a valid email address, or leave it blank.';

  const state = clean(body.state, 2).toUpperCase() || 'TX';
  if (!US_STATES.includes(state)) errors.state = 'Use a two-letter US state code.';

  const zip = clean(body.zip, 5);
  if (zip && !/^\d{5}$/.test(zip)) errors.zip = 'ZIP code must be 5 digits.';

  const photo = clean(body.photo, 300);
  if (photo && !/^(\/|https?:\/\/)/.test(photo)) {
    errors.photo = 'Use a path starting with / or a full https:// URL.';
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    data: {
      first,
      last,
      dob,
      sex,
      phone: phoneDigits,
      email,
      address: {
        line1: clean(body.line1, 120),
        city: clean(body.city, 80) || 'Round Rock',
        state,
        zip
      },
      insurance: {
        provider: clean(body.insuranceProvider, 80),
        memberId: clean(body.insuranceMemberId, 40)
      },
      allergies: clean(body.allergies, 200),
      photo,
      notes: clean(body.notes, 600)
    }
  };
}

function validateCondition(body = {}) {
  const errors = {};
  const name = clean(body.name, 120);
  if (name.length < 2) errors.name = 'Enter the condition or diagnosis.';

  const status = ['active', 'monitoring', 'resolved'].includes(body.status) ? body.status : 'active';
  const notedOn = clean(body.notedOn, 10) || todayISO();
  if (!isISODate(notedOn)) errors.notedOn = 'Use a valid date (YYYY-MM-DD).';

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    data: {
      id: newId(),
      name,
      icd: clean(body.icd, 20),
      status,
      notedOn,
      doctor: clean(body.doctor, 80),
      notes: clean(body.notes, 600),
      createdAt: new Date().toISOString()
    }
  };
}

/**
 * Per-patient payment / remittance details. Every field is optional: blank
 * means "use the hospital default", so staff only fill in what differs.
 */
function validatePaymentDetails(body = {}) {
  const errors = {};

  const state = clean(body.state, 2).toUpperCase();
  if (state && !US_STATES.includes(state)) errors.state = 'Use a two-letter US state code.';

  const zip = clean(body.zip, 10);
  if (zip && !/^\d{5}(-\d{4})?$/.test(zip)) errors.zip = 'ZIP code must be 5 digits, or ZIP+4.';

  // strip the spaces people paste from banking apps before checking the length
  const routingNumber = clean(body.routingNumber, 20).replace(/\s+/g, '');
  if (routingNumber && !/^\d{9}$/.test(routingNumber)) errors.routingNumber = 'Routing numbers are 9 digits.';

  const accountNumber = clean(body.accountNumber, 40).replace(/\s+/g, '');
  if (accountNumber && !/^[0-9A-Za-z-]{4,34}$/.test(accountNumber)) {
    errors.accountNumber = 'Use 4–34 letters, digits or dashes.';
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    data: {
      name: clean(body.name, 120),
      line1: clean(body.line1, 120),
      line2: clean(body.line2, 120),
      city: clean(body.city, 80),
      state,
      zip,
      bankName: clean(body.bankName, 80),
      accountName: clean(body.accountName, 120),
      accountNumber,
      routingNumber,
      note: clean(body.note, 300)
    }
  };
}

function validateReport(body = {}) {
  const errors = {};
  const title = clean(body.title, 120);
  if (title.length < 3) errors.title = 'Give the report a title.';

  const performedOn = clean(body.performedOn, 10) || todayISO();
  if (!isISODate(performedOn)) errors.performedOn = 'Use a valid date (YYYY-MM-DD).';

  const types = ['Laboratory', 'Imaging', 'Pathology', 'Cardiology', 'Discharge summary', 'Other'];
  const type = types.includes(body.type) ? body.type : 'Laboratory';
  const status = body.status === 'final' ? 'final' : 'draft';

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    data: {
      id: newId(),
      title,
      type,
      performedOn,
      doctor: clean(body.doctor, 80),
      summary: clean(body.summary, 1200),
      status,
      createdAt: new Date().toISOString()
    }
  };
}

/**
 * A bill is created with up to four line items in one pass (no-JS friendly:
 * fixed rows rather than an "add row" widget).
 */
function validateBill(body = {}, nextNumber) {
  const errors = {};

  // Forms post flat fields (item1_desc, item1_qty, …) because the app parses
  // application/x-www-form-urlencoded in "simple" mode; JSON callers may send
  // a nested items array instead.
  const rows = Array.isArray(body.items)
    ? body.items
    : [1, 2, 3, 4].map((n) => ({
        desc: body[`item${n}_desc`],
        code: body[`item${n}_code`],
        qty: body[`item${n}_qty`],
        unitPrice: body[`item${n}_unitPrice`]
      }));

  const items = [];
  rows.forEach((row, i) => {
    if (!row) return;
    const desc = clean(row.desc, 120);
    const unitPrice = toCents(row.unitPrice);
    const qty = Math.max(1, Math.min(99, Number(row.qty) || 1));
    if (!desc && (unitPrice === null || unitPrice === 0)) return; // blank row
    if (desc.length < 2) return (errors[`item${i}`] = 'Describe each charge.');
    if (unitPrice === null || unitPrice < 0) return (errors[`item${i}`] = 'Enter a valid price.');
    items.push({ id: newId(), desc, code: clean(row.code, 20).toUpperCase(), qty, unitPrice });
  });

  if (items.length === 0 && !errors.item0) errors.items = 'Add at least one charge to the bill.';

  const dueOn = clean(body.dueOn, 10) || null;
  if (dueOn && !isISODate(dueOn)) errors.dueOn = 'Use a valid due date (YYYY-MM-DD).';

  const discount = toCents(body.adjustment);
  const adjustments = [];
  if (discount === null) {
    if (clean(body.adjustment, 20)) errors.adjustment = 'Enter a valid adjustment amount.';
  } else if (discount > 0) {
    adjustments.push({
      id: newId(),
      desc: clean(body.adjustmentLabel, 80) || 'Insurance / financial adjustment',
      amount: discount
    });
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    data: {
      id: newId(),
      number: nextNumber,
      issuedOn: todayISO(),
      dueOn,
      items,
      adjustments,
      payments: [],
      notes: clean(body.notes, 600),
      createdBy: 'admin',
      createdAt: new Date().toISOString()
    }
  };
}

function validatePayment(body = {}) {
  const errors = {};
  const amount = toCents(body.amount);
  if (amount === null || amount <= 0) errors.amount = 'Enter the amount received.';
  const methods = ['Bank transfer', 'Card', 'Cash', 'Check', 'Insurance'];
  const method = methods.includes(body.method) ? body.method : 'Bank transfer';
  const paidOn = clean(body.paidOn, 10) || todayISO();
  if (!isISODate(paidOn)) errors.paidOn = 'Use a valid date (YYYY-MM-DD).';

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    data: {
      id: newId(),
      amount,
      method,
      paidOn,
      reference: clean(body.reference, 60),
      recordedAt: new Date().toISOString()
    }
  };
}

/* ------------------------------------------------------------------ *
 * Data API (delegated)
 * ------------------------------------------------------------------ */

const init = () => backend.init();

const all = () => backend.listPatients();

const find = (ref) => (isRef(normalizeRef(ref)) ? backend.findPatient(normalizeRef(ref)) : Promise.resolve(null));

const search = (q) => backend.searchPatients(q);

const create = (input) => backend.createPatient(input);

const setPatientStatus = (ref, status) => backend.setPatientStatus(normalizeRef(ref), status);

const setPayment = (ref, payment) => backend.setPayment(normalizeRef(ref), payment);

const addCondition = (ref, data_) => backend.addCondition(normalizeRef(ref), data_);

const setConditionStatus = (ref, id, status) => backend.setConditionStatus(normalizeRef(ref), id, status);

const addReport = (ref, data_) => backend.addReport(normalizeRef(ref), data_);

const setReportStatus = (ref, id, status) => backend.setReportStatus(normalizeRef(ref), id, status);

const nextBillNumber = () => backend.nextBillNumber();

const addBill = (ref, bill) => backend.addBill(normalizeRef(ref), bill);

const addPayment = (ref, number, payment) => backend.addPayment(normalizeRef(ref), number, payment);

function findBill(patient, number) {
  const wanted = String(number || '').trim().toUpperCase();
  return (patient.bills || []).find((b) => b.number.toUpperCase() === wanted) || null;
}

module.exports = {
  init,
  all,
  find,
  search,
  create,
  setPatientStatus,
  setPayment,
  validatePaymentDetails,
  validatePayment,
  addCondition,
  setConditionStatus,
  addReport,
  setReportStatus,
  addBill,
  addPayment,
  nextBillNumber,
  findBill,
  billTotals,
  patientTotals,
  statusLabel,
  validatePatient,
  validateCondition,
  validateReport,
  validateBill,
  validatePayment,
  isRef,
  normalizeRef,
  toCents,
  money,
  formatPhone,
  clean,
  newId,
  REF_ALPHABET,
  storeKind: data.kind
};

'use strict';

/**
 * Smoke tests for the API and page routes.
 * Run with: npm test   (no extra dependencies — uses Node's built-in test runner)
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Use a throwaway data directory so tests never touch real bookings.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-test-'));
process.env.DATA_DIR = tmp;

const { app } = require('../server');
const store = require('../lib/store');
const patientRecords = require('../lib/patients');

let server;
let base;

before(async () => {
  await store.init();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const booking = {
  name: 'Jordan Alvarez',
  phone: '(512) 555-0142',
  email: 'jordan@example.com',
  patient: 'New patient',
  dept: 'cardio',
  doctor: 'Dr. Amanda Reyes',
  date: '2099-01-05',
  time: '10:30 AM',
  reason: 'Chest tightness during exercise'
};

const post = (url, body, cookie) =>
  fetch(base + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body)
  });

test('home page renders', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Cedar Ridge Medical Center/);
  assert.match(html, /\/images\/hero\.jpg/);
});

test('unknown route returns a 404 page', async () => {
  const res = await fetch(base + '/does-not-exist');
  assert.equal(res.status, 404);
  assert.match(await res.text(), /Page not found/);
});

test('appointment validation rejects empty submissions', async () => {
  const res = await post('/api/appointments', {});
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.ok(body.errors.name && body.errors.phone && body.errors.dept && body.errors.time);
});

test('appointment validation enforces physician/department match', async () => {
  const res = await post('/api/appointments', { ...booking, doctor: 'Dr. Rachel Bennett' });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.match(body.errors.doctor, /does not practise/);
});

test('past dates are rejected', async () => {
  const res = await post('/api/appointments', { ...booking, date: '2000-01-01' });
  assert.equal(res.status, 422);
  assert.ok((await res.json()).errors.date);
});

test('booking is created, listed for its own cookie only, then cancelled', async () => {
  const created = await post('/api/appointments', booking);
  assert.equal(created.status, 201);
  const cookie = (created.headers.get('set-cookie') || '').split(';')[0];
  const { appointment } = await created.json();
  assert.match(appointment.ref, /^CRM-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal(appointment.deptLabel, 'Cardiology');

  const mine = await fetch(base + '/api/appointments', { headers: { cookie } });
  const mineBody = await mine.json();
  assert.ok(mineBody.appointments.some((a) => a.ref === appointment.ref));

  const stranger = await fetch(base + '/api/appointments');
  assert.equal((await stranger.json()).count, 0, 'other visitors must not see this booking');

  const deleted = await fetch(base + `/api/appointments/${appointment.ref}`, { method: 'DELETE', headers: { cookie } });
  assert.equal((await deleted.json()).ok, true);

  const after = await (await fetch(base + '/api/appointments', { headers: { cookie } })).json();
  assert.equal(after.count, 0);
});

test('physicians endpoint filters by department', async () => {
  const res = await fetch(base + '/api/doctors?dept=paeds');
  const body = await res.json();
  assert.equal(body.doctors.length, 2);
  assert.ok(body.doctors.every((d) => d.dept === 'paeds'));
});

test('contact form validates and stores a message', async () => {
  const bad = await post('/api/contact', { name: 'A', email: 'nope', message: 'short' });
  assert.equal(bad.status, 422);

  const good = await post('/api/contact', {
    name: 'Dana Whitfield',
    email: 'dana@example.com',
    subject: 'General inquiry',
    message: 'Do you accept Blue Cross PPO for cardiology visits?'
  });
  assert.equal(good.status, 201);
  assert.ok((await store.messages.all()).length >= 1);
});

test('health endpoint responds', async () => {
  const body = await (await fetch(base + '/api/health')).json();
  assert.equal(body.ok, true);
});

test('new content pages render with their content', async () => {
  const pages = [
    ['/stories', /Patient stories/],
    ['/patient-info', /Your first visit/],
    ['/insurance', /Billing &amp; insurance/],
    ['/about', /About Cedar Ridge/]
  ];
  for (const [url, pattern] of pages) {
    const res = await fetch(base + url);
    assert.equal(res.status, 200, `${url} should return 200`);
    assert.match(await res.text(), pattern, `${url} should render its heading`);
  }
});

test('stories page lists every story and the homepage features six', async () => {
  const stories = await (await fetch(base + '/stories')).text();
  const cards = (stories.match(/class="story-card/g) || []).length;
  assert.equal(cards, 9, 'nine cards beside the featured story (ten stories total)');
  assert.match(stories, /Featured story/);

  const home = await (await fetch(base + '/')).text();
  assert.equal((home.match(/class="story-card/g) || []).length, 6);
  assert.match(home, /\/images\/emergency\.jpg/);
  assert.match(home, /\/images\/pediatrics\.jpg/);
});

/* ------------------------------------------------------------------ *
 * Patient records: staff console + public tracker
 * ------------------------------------------------------------------ */

/** Cookie-aware fetch helper: keeps the session between admin requests. */
function makeClient() {
  let cookie = '';
  return async function call(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (cookie) headers.cookie = cookie;
    let body = options.body;
    if (body && typeof body === 'object' && !Buffer.isBuffer(body)) {
      body = new URLSearchParams(body).toString();
      headers['content-type'] = 'application/x-www-form-urlencoded';
    }
    const res = await fetch(base + path, { ...options, body, headers, redirect: 'manual' });
    const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const raw of set) {
      const pair = raw.split(';')[0];
      if (pair.startsWith('crm_admin=')) cookie = pair;
    }
    const text = await res.text();
    return { status: res.status, location: res.headers.get('location'), text };
  };
}

async function signIn() {
  const call = makeClient();
  const login = await call('/admin/login', { method: 'POST', body: { password: 'cedarridge' } });
  return { call, login };
}

let patientRef;
let billNumber;

test('admin area redirects anonymous visitors to the sign-in page', async () => {
  const call = makeClient();
  const res = await call('/admin');
  assert.equal(res.status, 303);
  assert.match(res.location, /^\/admin\/login/);

  const patients = await call('/admin/patients');
  assert.equal(patients.status, 303);

  const api = await call('/admin/api/patients');
  assert.equal(api.status, 401);
});

test('wrong admin password is rejected', async () => {
  const call = makeClient();
  const res = await call('/admin/login', { method: 'POST', body: { password: 'wrong-password' } });
  assert.equal(res.status, 401);
  assert.match(res.text, /not correct/);
});

test('staff can sign in and see the dashboard', async () => {
  const { call, login } = await signIn();
  assert.equal(login.status, 303);
  assert.equal(login.location, '/admin');
  const dash = await call('/admin');
  assert.equal(dash.status, 200);
  assert.match(dash.text, /Today at a glance/);
  assert.match(dash.text, /Outstanding balance/);
});

test('registering a patient issues a reference code', async () => {
  const { call } = await signIn();
  const res = await call('/admin/patients', {
    method: 'POST',
    body: {
      first: 'Amelia',
      last: 'Ortiz',
      dob: '1978-04-12',
      sex: 'Female',
      phone: '(512) 555-0188',
      email: 'amelia.ortiz@example.com',
      line1: '88 Pecan Grove Rd',
      city: 'Round Rock',
      state: 'TX',
      zip: '78664',
      insuranceProvider: 'Blue Cross Blue Shield',
      insuranceMemberId: 'BCS-99120',
      allergies: 'Penicillin'
    }
  });
  assert.equal(res.status, 303);
  const match = res.location.match(/^\/admin\/patients\/(PT-[A-Z0-9]{4}-[A-Z0-9]{4})/);
  assert.ok(match, `expected a patient reference in ${res.location}`);
  patientRef = match[1];

  const chart = await call(`/admin/patients/${patientRef}`);
  assert.equal(chart.status, 200);
  assert.match(chart.text, /Amelia/);
  assert.match(chart.text, /BCS-99120/);
});

test('invalid patient registration is rejected with 422', async () => {
  const { call } = await signIn();
  const res = await call('/admin/patients', {
    method: 'POST',
    body: { first: '', last: '', dob: 'not-a-date', phone: '123' }
  });
  assert.equal(res.status, 422);
  assert.match(res.text, /Check the highlighted fields/);
});

test('conditions and reports are filed against the chart', async () => {
  const { call } = await signIn();

  const cond = await call(`/admin/patients/${patientRef}/conditions`, {
    method: 'POST',
    body: {
      name: 'Type 2 diabetes',
      icd: 'E11.9',
      status: 'monitoring',
      notedOn: '2026-11-02',
      doctor: 'Dr. Reyes',
      notes: 'Metformin 500mg twice daily; A1c review in three months.'
    }
  });
  assert.equal(cond.status, 303);

  const report = await call(`/admin/patients/${patientRef}/reports`, {
    method: 'POST',
    body: {
      title: 'Chest X-ray, two views',
      type: 'Imaging',
      performedOn: '2026-12-01',
      doctor: 'Dr. Whitfield',
      summary: 'No acute cardiopulmonary abnormality.',
      status: 'final'
    }
  });
  assert.equal(report.status, 303);

  const chart = await call(`/admin/patients/${patientRef}`);
  assert.match(chart.text, /Type 2 diabetes/);
  assert.match(chart.text, /No acute cardiopulmonary abnormality/);
});

test('an invoice is created with totalled charges', async () => {
  const { call } = await signIn();
  const res = await call(`/admin/patients/${patientRef}/bills`, {
    method: 'POST',
    body: {
      'item1_desc': 'Emergency department visit, level 3',
      'item1_code': '99284',
      'item1_qty': '1',
      'item1_unitPrice': '650.00',
      'item2_desc': 'Chest X-ray, single view',
      'item2_code': '71045',
      'item2_qty': '2',
      'item2_unitPrice': '95.00',
      'item3_desc': '',
      'item3_unitPrice': '',
      dueOn: '2027-01-15',
      adjustment: '40.00',
      adjustmentLabel: 'Insurance adjustment'
    }
  });
  assert.equal(res.status, 303);

  const chart = await call(`/admin/patients/${patientRef}`);
  const match = chart.text.match(/INV-\d{4}-\d+/);
  assert.ok(match, 'expected an invoice number on the chart');
  billNumber = match[0];
  // 650 + 2 × 95 = 840, less a 40 adjustment = 800
  assert.match(chart.text, /\$800\.00/);
});

test('a bill with no charges is rejected', async () => {
  const { call } = await signIn();
  const res = await call(`/admin/patients/${patientRef}/bills`, {
    method: 'POST',
    body: { 'item1_desc': '', 'item1_unitPrice': '' }
  });
  assert.equal(res.status, 422);
  assert.match(res.text, /at least one charge/);
});

test('posting a payment reduces the balance', async () => {
  const { call } = await signIn();
  const res = await call(`/admin/patients/${patientRef}/bills/${billNumber}/payments`, {
    method: 'POST',
    body: { amount: '300.00', method: 'Bank transfer', paidOn: '2026-12-20', reference: 'ACH-88121' }
  });
  assert.equal(res.status, 303);

  const chart = await call(`/admin/patients/${patientRef}`);
  assert.match(chart.text, /\$500\.00/); // 800 − 300
  assert.match(chart.text, /Partly paid/);
});

test('the public tracker needs a valid reference code', async () => {
  const call = makeClient();
  const missing = await call('/track/PT-ZZZZ-ZZZZ');
  assert.equal(missing.status, 404);
  assert.match(missing.text, /No record matches/);

  const search = await call('/track?ref=pt-zzzz-zzzz');
  assert.equal(search.status, 303);
  assert.equal(search.location, '/track/PT-ZZZZ-ZZZZ');
});

test('the tracker shows the chart with personal details masked', async () => {
  const call = makeClient();
  const res = await call(`/track/${patientRef}`);
  assert.equal(res.status, 200);
  assert.match(res.text, /Amelia O\./); // surname reduced to an initial
  assert.ok(!res.text.includes('Ortiz'), 'surname should be masked');
  assert.ok(!res.text.includes('amelia.ortiz@example.com'), 'email should be masked');
  assert.match(res.text, /Type 2 diabetes/);
  assert.match(res.text, /Chest X-ray, two views/);
  assert.match(res.text, new RegExp(billNumber));
});

test('the public API returns the record as JSON', async () => {
  const call = makeClient();
  const res = await call(`/api/track/${patientRef}`);
  assert.equal(res.status, 200);
  const body = JSON.parse(res.text);
  assert.equal(body.ok, true);
  assert.equal(body.patient.ref, patientRef);
  assert.equal(body.totals.balance, 50000); // cents
  assert.equal(body.bills[0].number, billNumber);
  assert.equal(body.bills[0].payUrl, `/pay/${patientRef}/${billNumber}`);
});

test('the pay page shows the bill and the bank details to copy', async () => {
  const call = makeClient();
  const res = await call(`/pay/${patientRef}/${billNumber}`);
  assert.equal(res.status, 200);
  assert.match(res.text, /Pay by bank transfer/);
  assert.match(res.text, /110000000/); // routing number
  assert.match(res.text, /000123456789/); // account number
  assert.match(res.text, new RegExp(`${patientRef} ${billNumber}`)); // required transfer reference
  assert.match(res.text, /\$500\.00/);
});

test('a patient payment notice is logged for staff to verify', async () => {
  const call = makeClient();
  const res = await call(`/pay/${patientRef}/${billNumber}/notice`, {
    method: 'POST',
    body: { amount: '500.00', method: 'Bank transfer', payerName: 'Amelia O.', payerPhone: '(512) 555-0188', note: 'Sent from Frost app' }
  });
  assert.equal(res.status, 303);

  const { call: admin } = await signIn();
  const chart = await admin(`/admin/patients/${patientRef}`);
  assert.match(chart.text, /Payment claims from the patient/);
});

test('admin JSON API lists the patient with their balance', async () => {
  const { call } = await signIn();
  const res = await call(`/admin/api/patients/${patientRef}`);
  assert.equal(res.status, 200);
  const body = JSON.parse(res.text);
  assert.equal(body.patient.first, 'Amelia');
  assert.equal(body.totals.balance, 50000);
  assert.equal(body.bills[0].status, 'partial');
});

test('signing out clears the session', async () => {
  const { call } = await signIn();
  const out = await call('/admin/logout', { method: 'POST' });
  assert.equal(out.status, 303);
  const after = await call('/admin');
  assert.equal(after.status, 303);
});

test('every bill downloads as a branded PDF', async () => {
  const res = await fetch(`${base}/pay/${patientRef}/${billNumber}/pdf`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(res.headers.get('content-disposition'), /\.pdf/);

  const buffer = Buffer.from(await res.arrayBuffer());
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
  assert.ok(buffer.length > 8000, 'expected a non-trivial PDF');
  assert.ok(buffer.includes('/FontFile2'), 'PDFs embed the brand typefaces');
});

test('a patient statement downloads as a PDF', async () => {
  const res = await fetch(`${base}/track/${patientRef}/statement.pdf`);
  assert.equal(res.status, 200);
  const buffer = Buffer.from(await res.arrayBuffer());
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
});

test('medical reports download as PDFs, gated by the patient reference', async () => {
  const chart = await fetch(`${base}/track/${patientRef}`);
  const html = await chart.text();
  const reportPath = html.match(/\/track\/[A-Z0-9-]+\/reports\/[^"]+?\/pdf/);
  assert.ok(reportPath, 'expected a report PDF link on the record page');

  const res = await fetch(base + reportPath[0]);
  assert.equal(res.status, 200);
  const buffer = Buffer.from(await res.arrayBuffer());
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');

  const missing = await fetch(`${base}/track/PT-XXXX-XXXX/reports/nope/pdf`);
  assert.equal(missing.status, 404);
});

test('staff can give one patient their own payment details', async () => {
  const { call: admin } = await signIn();

  // the chart starts on the hospital defaults
  const before = await admin(`/admin/patients/${patientRef}`);
  assert.match(before.text, /Hospital defaults/);
  assert.match(before.text, /110000000/);

  const saved = await admin(`/admin/patients/${patientRef}/payment`, {
    method: 'POST',
    body: {
      name: 'Lone Star Cardiology Associates',
      line1: '2200 Guadalupe St',
      line2: 'Suite 400',
      city: 'Austin',
      state: 'TX',
      zip: '78705',
      bankName: 'Austin Telco FCU',
      accountName: 'Lone Star Cardiology Escrow',
      accountNumber: '9988776655',
      routingNumber: '311079315',
      note: 'Include the patient reference on your transfer.'
    }
  });
  assert.equal(saved.status, 303);

  // the public pay page shows this patient's details, not the hospital's
  const call = makeClient();
  const res = await call(`/pay/${patientRef}/${billNumber}`);
  assert.equal(res.status, 200);
  assert.match(res.text, /Lone Star Cardiology Escrow/);
  assert.match(res.text, /9988776655/);
  assert.match(res.text, /311079315/);
  assert.match(res.text, /2200 Guadalupe St/);
  assert.match(res.text, /Include the patient reference on your transfer/);
  assert.doesNotMatch(res.text, /000123456789/);

  // and the branded invoice PDF is still generated
  const pdf = await call(`/pay/${patientRef}/${billNumber}/pdf`);
  assert.equal(pdf.status, 200);

  // clearing it puts the patient back on the hospital defaults
  const cleared = await admin(`/admin/patients/${patientRef}/payment/clear`, { method: 'POST' });
  assert.equal(cleared.status, 303);
  const after = await makeClient()(`/pay/${patientRef}/${billNumber}`);
  assert.match(after.text, /000123456789/);
  assert.doesNotMatch(after.text, /9988776655/);
});

test('payment details are validated before they are saved', async () => {
  const { call: admin } = await signIn();
  const res = await admin(`/admin/patients/${patientRef}/payment`, {
    method: 'POST',
    body: { routingNumber: '12345', zip: 'abc', state: 'ZZ' }
  });
  assert.equal(res.status, 422);
  assert.match(res.text, /Routing numbers are 9 digits/);
  assert.match(res.text, /Use a two-letter US state code/);

  // nothing was written
  const pay = await makeClient()(`/pay/${patientRef}/${billNumber}`);
  assert.match(pay.text, /000123456789/);
});

test('one patient can be separate from the next', async () => {
  const { call: admin } = await signIn();
  await admin(`/admin/patients/${patientRef}/payment`, {
    method: 'POST',
    body: { accountNumber: '5555444433', routingNumber: '111000025', name: 'Escrow Account' }
  });

  const mine = await makeClient()(`/pay/${patientRef}/${billNumber}`);
  assert.match(mine.text, /5555444433/);

  // a second record is unaffected — its page still shows the shared defaults
  const other = await patientRecords.create({
    first: 'Second',
    last: 'Patient',
    dob: '1990-05-05',
    sex: 'Not recorded',
    phone: '5125550199',
    email: '',
    address: { line1: '9 Elm St', city: 'Round Rock', state: 'TX', zip: '78664' },
    insurance: { provider: '', memberId: '' }
  });
  const number = await patientRecords.nextBillNumber();
  await patientRecords.addBill(other.ref, {
    number,
    issuedOn: '2026-12-01',
    dueOn: '2026-12-31',
    items: [{ desc: 'Office visit', code: '99213', qty: 1, unitPrice: 12000 }],
    adjustments: [],
    payments: []
  });
  const theirs = await makeClient()(`/pay/${other.ref}/${number}`);
  assert.equal(theirs.status, 200);
  assert.match(theirs.text, /000123456789/);
  assert.doesNotMatch(theirs.text, /5555444433/);

  await admin(`/admin/patients/${patientRef}/payment/clear`, { method: 'POST' });
});

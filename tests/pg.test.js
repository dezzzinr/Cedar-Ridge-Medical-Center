'use strict';

/**
 * Postgres/Neon integration tests.
 *
 * These only run when TEST_DATABASE_URL points at a database you don't mind
 * wiping — every table is truncated before the suite starts.
 *
 *   TEST_DATABASE_URL="postgresql://user:pass@host/db?sslmode=require" \
 *     node --test tests/pg.test.js
 *
 * The JSON-backend suite in api.test.js runs regardless and needs no database.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const CONNECTION = process.env.TEST_DATABASE_URL;
const skip = CONNECTION ? false : 'Set TEST_DATABASE_URL to run the Postgres suite';

if (CONNECTION) process.env.DATABASE_URL = CONNECTION;

const { app } = require('../server');
const db = require('../lib/db');
const store = require('../lib/store');

let server;
let base;

function makeClient() {
  const jar = {};
  return async function call(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    const cookies = Object.entries(jar)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    if (cookies) headers.cookie = cookies;

    let body = options.body;
    if (body && typeof body === 'object' && !(options.headers && options.headers['content-type'])) {
      body = new URLSearchParams(body).toString();
      headers['content-type'] = 'application/x-www-form-urlencoded';
    }

    const res = await fetch(base + path, { ...options, body, headers, redirect: 'manual' });
    for (const raw of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
      const [pair] = raw.split(';');
      const i = pair.indexOf('=');
      jar[pair.slice(0, i)] = pair.slice(i + 1);
    }
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  };
}

before(async () => {
  if (skip) return;
  await db.init();
  const ready = await db.schemaReady();
  if (!ready) throw new Error('Run "npm run db:init" against TEST_DATABASE_URL first.');
  await db.query(`
    truncate table payments, bill_adjustments, bill_items, bills, payment_notices,
                    reports, conditions, patients, appointments, contact_messages
    restart identity cascade
  `);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (skip) return;
  server.close();
  await db.close();
});

test('the store is backed by Postgres when DATABASE_URL is set', { skip }, () => {
  assert.equal(store.USE_POSTGRES, true);
  assert.equal(store.backend, 'postgres');
});

test('patient records round-trip through Postgres', { skip }, async () => {
  const call = makeClient();
  await call('/admin/login', { method: 'POST', body: { password: 'cedarridge' } });

  const created = await call('/admin/patients', {
    method: 'POST',
    body: {
      first: 'Nadia',
      last: 'Haddad',
      dob: '1989-03-05',
      sex: 'Female',
      phone: '(512) 555-0199',
      email: 'nadia@example.com',
      line1: '3 Cypress Bend',
      city: 'Round Rock',
      state: 'TX',
      zip: '78664'
    }
  });
  assert.equal(created.status, 303);
  const ref = created.location.match(/(PT-[A-Z0-9]{4}-[A-Z0-9]{4})/)[1];

  await call(`/admin/patients/${ref}/conditions`, {
    method: 'POST',
    body: { name: 'Migraine', icd: 'G43.909', status: 'monitoring', notedOn: '2026-12-01', doctor: 'Dr. Brooks', notes: 'Aura, 2–3 episodes a month.' }
  });
  await call(`/admin/patients/${ref}/reports`, {
    method: 'POST',
    body: { title: 'MRI brain', type: 'Imaging', performedOn: '2026-12-02', doctor: 'Dr. Okafor', summary: 'No acute intracranial abnormality.', status: 'final' }
  });
  await call(`/admin/patients/${ref}/bills`, {
    method: 'POST',
    body: {
      item1_desc: 'Neurology consultation',
      item1_code: '99244',
      item1_qty: '1',
      item1_unitPrice: '210.00',
      item2_desc: 'MRI brain without contrast',
      item2_code: '70551',
      item2_qty: '1',
      item2_unitPrice: '780.00',
      dueOn: '2027-02-01',
      adjustment: '40.00',
      adjustmentLabel: 'Prompt-pay discount'
    }
  });

  const chart = await call(`/admin/patients/${ref}`);
  assert.equal(chart.status, 200);
  const invoice = chart.text.match(/INV-\d{4}-\d+/)[0];
  assert.match(chart.text, /\$950\.00/); // 210 + 780 − 40

  // The row really is in Postgres, not in a JSON file on disk.
  const { rows } = await db.query('select count(*)::int as n from bills where patient_ref = $1', [ref]);
  assert.equal(rows[0].n, 1);

  const paid = await call(`/admin/patients/${ref}/bills/${invoice}/payments`, {
    method: 'POST',
    body: { amount: '500.00', method: 'Bank transfer', paidOn: '2026-12-27', reference: 'ACH-1234' }
  });
  assert.equal(paid.status, 303);

  const after = await call(`/admin/patients/${ref}`);
  assert.match(after.text, /\$450\.00/);

  const { rows: sums } = await db.query(
    `select coalesce(sum(p.amount_cents),0)::int as paid
       from payments p join bills b on b.id = p.bill_id
      where b.patient_ref = $1`,
    [ref]
  );
  assert.equal(sums[0].paid, 50000);
});

test('the public tracker and pay page read the same record', { skip }, async () => {
  const admin = makeClient();
  await admin('/admin/login', { method: 'POST', body: { password: 'cedarridge' } });
  const list = await admin('/admin/api/patients');
  const { patients } = JSON.parse(list.text);
  const ref = patients[0].ref;

  const billing = await admin(`/admin/api/patients/${ref}`);
  const invoice = JSON.parse(billing.text).bills[0].number;

  const visitor = makeClient();
  const track = await visitor(`/track/${ref}`);
  assert.equal(track.status, 200);
  assert.match(track.text, /Nadia H\./);

  const pay = await visitor(`/pay/${ref}/${invoice}`);
  assert.equal(pay.status, 200);
  assert.match(pay.text, /110000000/);

  const notice = await visitor(`/pay/${ref}/${invoice}/notice`, {
    method: 'POST',
    body: { amount: '450.00', method: 'Bank transfer', payerName: 'Nadia H.' }
  });
  assert.equal(notice.status, 303);

  const { rows } = await db.query('select status, amount_cents from payment_notices where patient_ref = $1', [ref]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'pending');
  assert.equal(rows[0].amount_cents, 45000);
});

test('website forms write to Postgres and stay scoped to the visitor', { skip }, async () => {
  const visitor = makeClient();
  const date = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const booking = await visitor('/api/appointments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Dana Fields',
      phone: '(512) 555-0123',
      email: 'dana@example.com',
      dept: 'ortho',
      doctor: '',
      date,
      time: '9:00 AM',
      patient: 'New patient',
      reason: 'Knee pain'
    })
  });
  assert.equal(booking.status, 201);
  const ref = JSON.parse(booking.text).appointment.ref;

  const mine = JSON.parse((await visitor('/api/appointments')).text);
  assert.equal(mine.count, 1);

  const stranger = makeClient();
  const other = await stranger('/api/appointments');
  assert.equal(JSON.parse(other.text).count, 0);

  const cancelled = await visitor(`/api/appointments/${ref}`, { method: 'DELETE' });
  assert.equal(cancelled.status, 200);

  const { rows } = await db.query('select count(*)::int as n from appointments where ref = $1', [ref]);
  assert.equal(rows[0].n, 0);
});

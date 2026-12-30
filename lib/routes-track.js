'use strict';

/**
 * Public (patient-facing) side of the record system:
 *
 *   /track            → enter a patient reference code
 *   /track/:ref       → chart summary: conditions, reports, bills
 *   /pay/:ref/:number → the bill, with bank details to copy for the transfer
 *
 * Personal identifiers are masked on these pages — the reference code is the
 * only thing a visitor needs to know, so we don't hand out a full record.
 */

const express = require('express');
const crypto = require('node:crypto');

const patients = require('./patients');
const billing = require('./billing');
const pdf = require('./pdf');
const store = require('./store');
const { todayISO, prettyDate } = require('./validate');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* Lookup throttling: reference codes are guessable if someone hammers us. */
const hits = new Map();
const WINDOW = 60 * 1000;
const MAX = 40;
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW);
  hits.set(ip, list);
  return list.length >= MAX;
}
function note(ip) {
  const list = hits.get(ip) || [];
  list.push(Date.now());
  hits.set(ip, list);
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, list] of hits) {
    const fresh = list.filter((t) => now - t < WINDOW);
    if (fresh.length) hits.set(ip, fresh);
    else hits.delete(ip);
  }
}, WINDOW).unref();

/* ------------------------------------------------------------------ *
 * Masking
 * ------------------------------------------------------------------ */

const initial = (s) => (String(s || '').trim()[0] || '').toUpperCase();

const maskName = (p) => `${p.first} ${initial(p.last)}.`;

const maskPhone = (digits) => (digits ? `(•••) •••-${String(digits).slice(-4)}` : '—');

const maskEmail = (email) => {
  if (!email) return '—';
  const [user, domain] = String(email).split('@');
  if (!domain) return '—';
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(2, user.length - 2))}@${domain}`;
};

const maskDob = (dob) => (dob ? `— — ${String(dob).slice(0, 4)}` : '—');

const publicPatient = (p) => ({
  ref: p.ref,
  name: maskName(p),
  firstName: p.first,
  photo: p.photo || '',
  initials: `${initial(p.first)}${initial(p.last)}`,
  dobYear: p.dob ? String(p.dob).slice(0, 4) : '—',
  dob: maskDob(p.dob),
  phone: maskPhone(p.phone),
  email: maskEmail(p.email),
  city: p.address && p.address.city ? `${p.address.city}, ${p.address.state}` : 'Round Rock, TX',
  status: p.status,
  since: p.createdAt
});

/* ------------------------------------------------------------------ *
 * Views
 * ------------------------------------------------------------------ */

router.use((req, res, next) => {
  res.locals.money = patients.money;
  res.locals.billTotals = patients.billTotals;
  res.locals.patientTotals = patients.patientTotals;
  res.locals.statusLabel = patients.statusLabel;
  res.locals.prettyDate = prettyDate;
  res.locals.BANK = billing.BANK;
  res.locals.billing = billing;
  res.locals.METHODS = billing.METHODS;
  res.locals.MAILING = billing.MAILING;
  res.locals.active = '';
  next();
});

router.get('/track', (req, res) => {
  // The search form is a plain GET, so /track?ref=… forwards to /track/REF.
  const submitted = patients.normalizeRef(req.query.ref);
  if (submitted) return res.redirect(303, `/track/${encodeURIComponent(submitted)}`);

  res.render('track', {
    active: '/track',
    title: 'Track your care & bills · Cedar Ridge Medical Center',
    description: 'Look up your record, reports and hospital bill with your patient reference code.',
    ref: '',
    error: null,
    notFound: null
  });
});

router.get(
  '/track/:ref',
  wrap(async (req, res, next) => {
    const ref = patients.normalizeRef(req.params.ref);
    const patient = patients.isRef(ref) ? await patients.find(ref) : null;
    if (!patient) {
      return res.status(404).render('track', {
        active: '/track',
        title: 'Reference not found · Cedar Ridge Medical Center',
        description: 'Look up your record and hospital bill with your patient reference code.',
        ref,
        error: null,
        notFound: ref
      });
    }
    if (limited(req.ip)) {
      return res.status(429).render('error', {
        active: '',
        title: 'Slow down · Cedar Ridge Medical Center',
        status: 429,
        message: 'Too many lookups from this connection. Please wait a minute and try again.'
      });
    }
    note(req.ip);

    const today = todayISO();
    res.render('track-result', {
      active: '/track',
      title: `Your record · ${patient.ref}`,
      description: 'Your conditions, reports and hospital bills.',
      patient: publicPatient(patient),
      raw: patient,
      bills: (patient.bills || []).map((b) => ({ ...b, totals: patients.billTotals(b, today) })),
      totals: patients.patientTotals(patient, today),
      conditions: patient.conditions || [],
      reports: patient.reports || [],
      today,
      sent: req.query.sent === '1'
    });
  })
);

router.get(
  '/pay/:ref/:number',
  wrap(async (req, res, next) => {
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();
    const bill = patients.findBill(patient, req.params.number);
    if (!bill) return next();

    const totals = patients.billTotals(bill, todayISO());
    const notices = await store.paymentNotices.list({
      patientRef: patient.ref,
      billNumber: bill.number,
      status: 'pending'
    });
    const notice = notices[0] || null;

    res.render('pay', {
      active: '/track',
      title: `Pay ${bill.number} · Cedar Ridge Medical Center`,
      description: 'View your hospital bill and pay by bank transfer, card, check or in person.',
      patient: publicPatient(patient),
      bill,
      totals,
      notice: notice || null,
      payment: billing.resolvePayment(patient),
      transferRef: billing.transferReference(patient, bill),
      sent: req.query.sent === '1',
      today: todayISO()
    });
  })
);

router.post(
  '/pay/:ref/:number/notice',
  wrap(async (req, res, next) => {
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();
    const bill = patients.findBill(patient, req.params.number);
    if (!bill) return next();

    const amount = patients.toCents(req.body.amount) || patients.billTotals(bill).balance;
    await store.paymentNotices.insert({
      id: crypto.randomUUID(),
      patientRef: patient.ref,
      billNumber: bill.number,
      amount,
      method: String(req.body.method || 'Bank transfer').slice(0, 40),
      payerName: patients.clean(req.body.payerName, 80),
      payerPhone: patients.clean(req.body.payerPhone, 20),
      note: patients.clean(req.body.note, 400),
      status: 'pending',
      createdAt: new Date().toISOString()
    });
    res.redirect(303, `/pay/${patient.ref}/${bill.number}?sent=1#notice`);
  })
);


/* ------------------------------------------------------------------ *
 * Branded PDF downloads
 * ------------------------------------------------------------------ */

function sendPdf(res, buffer, filename) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  res.setHeader('Content-Length', buffer.length);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buffer);
}

/** Invoice / bill */
router.get(
  '/pay/:ref/:number/pdf',
  wrap(async (req, res, next) => {
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();
    const bill = patients.findBill(patient, req.params.number);
    if (!bill) return next();

    const buffer = await pdf.invoicePdf({ patient, bill, totals: patients.billTotals(bill, todayISO()) });
    sendPdf(res, buffer, `${bill.number}.pdf`);
  })
);

/** A single medical report (both /reports/:id/pdf and /reports/:id.pdf work) */
router.get(
  ['/track/:ref/reports/:id/pdf', '/track/:ref/reports/:file'],
  wrap(async (req, res, next) => {
    const id = (req.params.id || req.params.file || '').replace(/\.pdf$/i, '');
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();
    const report = (patient.reports || []).find((r) => String(r.id) === id);
    if (!report) return next();

    const buffer = await pdf.reportPdf({ patient, report });
    const name = `${report.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}-${patient.ref}.pdf`;
    sendPdf(res, buffer, name);
  })
);

/** Everything on the account, in one statement */
router.get(
  '/track/:ref/statement.pdf',
  wrap(async (req, res, next) => {
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();

    const buffer = await pdf.statementPdf({ patient });
    sendPdf(res, buffer, `statement-${patient.ref}.pdf`);
  })
);

/* ------------------------------------------------------------------ *
 * JSON API
 * ------------------------------------------------------------------ */

router.get(
  '/api/track/:ref',
  wrap(async (req, res) => {
    if (limited(req.ip)) return res.status(429).json({ ok: false, message: 'Too many lookups. Try again shortly.' });
    note(req.ip);

    const patient = await patients.find(req.params.ref);
    if (!patient) return res.status(404).json({ ok: false, message: 'No record matches that reference code.' });

    const today = todayISO();
    res.json({
      ok: true,
      patient: publicPatient(patient),
      totals: patients.patientTotals(patient, today),
      conditions: patient.conditions.map((c) => ({ name: c.name, status: c.status, notedOn: c.notedOn })),
      reports: patient.reports.map((r) => ({ title: r.title, type: r.type, performedOn: r.performedOn, status: r.status })),
      bills: patient.bills.map((b) => {
        const t = patients.billTotals(b, today);
        return {
          number: b.number,
          issuedOn: b.issuedOn,
          dueOn: b.dueOn,
          total: t.total,
          balance: t.balance,
          status: t.status,
          payUrl: `/pay/${patient.ref}/${b.number}`
        };
      })
    });
  })
);

module.exports = router;

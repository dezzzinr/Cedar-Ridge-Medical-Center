'use strict';

/**
 * Staff-facing administration: register patients, record conditions, file
 * medical reports, raise invoices and post payments.
 *
 * Every action is a plain form POST that redirects (303), so the whole admin
 * area works without JavaScript. The client-side "copy" buttons are a
 * progressive enhancement only.
 */

const express = require('express');
const crypto = require('node:crypto');

const patients = require('./patients');
const billing = require('./billing');
const auth = require('./adminAuth');
const store = require('./store');
const { todayISO, prettyDate, formatPhone } = require('./validate');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ------------------------------------------------------------------ *
 * Shared view locals + flash messages
 * ------------------------------------------------------------------ */

const FLASH = {
  created: { type: 'ok', message: 'Patient registered. Share the reference code with them.' },
  condition: { type: 'ok', message: 'Condition added to the chart.' },
  'condition-status': { type: 'ok', message: 'Condition updated.' },
  report: { type: 'ok', message: 'Report filed to the chart.' },
  'report-status': { type: 'ok', message: 'Report status updated.' },
  bill: { type: 'ok', message: 'Invoice created.' },
  payment: { type: 'ok', message: 'Payment recorded against the invoice.' },
  'payment-details': { type: 'ok', message: 'Payment details saved for this patient.' },
  'payment-defaults': { type: 'ok', message: 'This patient is back on the hospital-wide payment details.' },
  discharged: { type: 'ok', message: 'Patient marked as discharged.' },
  reactivated: { type: 'ok', message: 'Patient re-activated.' }
};

router.use((req, res, next) => {
  res.locals.money = patients.money;
  res.locals.billTotals = patients.billTotals;
  res.locals.patientTotals = patients.patientTotals;
  res.locals.statusLabel = patients.statusLabel;
  res.locals.prettyDate = prettyDate;
  res.locals.formatPhone = formatPhone;
  res.locals.BANK = billing.BANK;
  res.locals.billing = billing;
  res.locals.METHODS = billing.METHODS;
  res.locals.adminAuthed = Boolean(auth.decode(req));
  res.locals.adminArea = true;
  res.locals.flash = FLASH[String(req.query.flash || '')] || null;
  res.locals.active = '';
  next();
});

/* ------------------------------------------------------------------ *
 * Sign in / out
 * ------------------------------------------------------------------ */

// Deliberately crude: 6 tries per 15 minutes per IP.
const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  attempts.set(ip, list);
  return list.length >= 6;
}
function noteFailure(ip) {
  const list = attempts.get(ip) || [];
  list.push(Date.now());
  attempts.set(ip, list);
}

const safeNext = (value) => {
  const next = String(value || '');
  return next.startsWith('/admin') && !next.startsWith('/admin/login') ? next : '/admin';
};

router.get('/login', (req, res) => {
  if (auth.decode(req)) return res.redirect(303, '/admin');
  res.render('admin/login', {
    title: 'Staff sign in · Cedar Ridge Medical Center',
    next: safeNext(req.query.next),
    error: null,
    locked: tooManyAttempts(req.ip)
  });
});

router.post('/login', (req, res) => {
  if (tooManyAttempts(req.ip)) {
    return res.status(429).render('admin/login', {
      title: 'Staff sign in · Cedar Ridge Medical Center',
      next: safeNext(req.body.next),
      error: 'Too many attempts. Wait 15 minutes and try again.',
      locked: true
    });
  }
  if (!auth.checkPassword(req.body.password)) {
    noteFailure(req.ip);
    return res.status(401).render('admin/login', {
      title: 'Staff sign in · Cedar Ridge Medical Center',
      next: safeNext(req.body.next),
      error: 'That password is not correct.',
      locked: false
    });
  }
  auth.issue(res);
  res.redirect(303, safeNext(req.body.next));
});

router.post('/logout', (req, res) => {
  auth.clear(res);
  res.redirect(303, '/admin/login');
});

/* ------------------------------------------------------------------ *
 * Everything below requires a session
 * ------------------------------------------------------------------ */

router.use(auth.requireAdmin);

router.get(
  '/',
  wrap(async (req, res) => {
    const rows = await patients.all();
    const notices = await store.paymentNotices.list({});
    const today = todayISO();

    const totals = rows.reduce(
      (acc, p) => {
        const t = patients.patientTotals(p, today);
        acc.billed += t.billed;
        acc.paid += t.paid;
        acc.balance += t.balance;
        acc.overdue += t.overdue;
        return acc;
      },
      { billed: 0, paid: 0, balance: 0, overdue: 0 }
    );

    res.render('admin/dashboard', {
      title: 'Admin dashboard · Cedar Ridge Medical Center',
      counts: {
        patients: rows.length,
        conditions: rows.reduce((n, p) => n + p.conditions.length, 0),
        reports: rows.reduce((n, p) => n + p.reports.length, 0),
        bills: rows.reduce((n, p) => n + p.bills.length, 0),
        notices: notices.filter((n) => n.status === 'pending').length
      },
      totals,
      recent: rows.slice(0, 6),
      noticeList: notices.filter((n) => n.status === 'pending').slice(0, 5),
      today
    });
  })
);

router.get(
  '/patients',
  wrap(async (req, res) => {
    const q = String(req.query.q || '');
    const rows = await patients.search(q);
    res.render('admin/patients', {
      title: 'Patients · Cedar Ridge Medical Center',
      rows,
      q,
      today: todayISO()
    });
  })
);

router.get('/patients/new', (req, res) => {
  res.render('admin/new-patient', {
    title: 'Register patient · Cedar Ridge Medical Center',
    values: {},
    errors: {},
    today: todayISO()
  });
});

router.post(
  '/patients',
  wrap(async (req, res) => {
    const result = patients.validatePatient(req.body);
    if (!result.ok) {
      return res.status(422).render('admin/new-patient', {
        title: 'Register patient · Cedar Ridge Medical Center',
        values: req.body,
        errors: result.errors,
        today: todayISO()
      });
    }
    const patient = await patients.create(result.data);
    res.redirect(303, `/admin/patients/${patient.ref}?flash=created`);
  })
);

router.get(
  '/patients/:ref',
  wrap(async (req, res, next) => {
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();
    const notices = await store.paymentNotices.list({ patientRef: patient.ref, status: 'pending' });
    res.render('admin/patient', {
      title: `${patient.first} ${patient.last} · ${patient.ref}`,
      patient,
      notices,
      totals: patients.patientTotals(patient, todayISO()),
      today: todayISO()
    });
  })
);

router.post(
  '/patients/:ref/status',
  wrap(async (req, res, next) => {
    const status = req.body.status === 'discharged' ? 'discharged' : 'active';
    const updated = await patients.setPatientStatus(req.params.ref, status);
    if (!updated) return next();
    res.redirect(303, `/admin/patients/${updated.ref}?flash=${status === 'discharged' ? 'discharged' : 'reactivated'}`);
  })
);

/* ---- conditions ---------------------------------------------------- */

router.post(
  '/patients/:ref/conditions',
  wrap(async (req, res, next) => {
    const result = patients.validateCondition(req.body);
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();
    if (!result.ok) {
      return res.status(422).render('admin/patient', {
        title: `${patient.first} ${patient.last} · ${patient.ref}`,
        patient,
        notices: [],
        totals: patients.patientTotals(patient, todayISO()),
        today: todayISO(),
        errors: { condition: result.errors },
        openPane: 'condition'
      });
    }
    await patients.addCondition(patient.ref, result.data);
    res.redirect(303, `/admin/patients/${patient.ref}?flash=condition#conditions`);
  })
);

router.post(
  '/patients/:ref/conditions/:id/status',
  wrap(async (req, res, next) => {
    const status = ['active', 'monitoring', 'resolved'].includes(req.body.status) ? req.body.status : 'active';
    const updated = await patients.setConditionStatus(req.params.ref, req.params.id, status);
    if (!updated) return next();
    res.redirect(303, `/admin/patients/${updated.ref}?flash=condition-status#conditions`);
  })
);

/* ---- reports ------------------------------------------------------- */

router.post(
  '/patients/:ref/reports',
  wrap(async (req, res, next) => {
    const result = patients.validateReport(req.body);
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();
    if (!result.ok) {
      return res.status(422).render('admin/patient', {
        title: `${patient.first} ${patient.last} · ${patient.ref}`,
        patient,
        notices: [],
        totals: patients.patientTotals(patient, todayISO()),
        today: todayISO(),
        errors: { report: result.errors },
        openPane: 'report'
      });
    }
    await patients.addReport(patient.ref, result.data);
    res.redirect(303, `/admin/patients/${patient.ref}?flash=report#reports`);
  })
);

router.post(
  '/patients/:ref/reports/:id/status',
  wrap(async (req, res, next) => {
    const status = req.body.status === 'final' ? 'final' : 'draft';
    const updated = await patients.setReportStatus(req.params.ref, req.params.id, status);
    if (!updated) return next();
    res.redirect(303, `/admin/patients/${updated.ref}?flash=report-status#reports`);
  })
);

/* ---- per-patient payment details ----------------------------------- */

router.post(
  '/patients/:ref/payment',
  wrap(async (req, res, next) => {
    const result = patients.validatePaymentDetails(req.body);
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();
    if (!result.ok) {
      const notices = await store.paymentNotices.list({ patientRef: patient.ref, status: 'pending' });
      return res.status(422).render('admin/patient', {
        title: `${patient.first} ${patient.last} · ${patient.ref}`,
        patient,
        notices,
        totals: patients.patientTotals(patient, todayISO()),
        today: todayISO(),
        errors: { payment: result.errors },
        paymentValues: { ...patient.payment, ...result.data },
        openPane: 'payment'
      });
    }
    await patients.setPayment(patient.ref, result.data);
    res.redirect(303, `/admin/patients/${patient.ref}?flash=payment-details#payment`);
  })
);

router.post(
  '/patients/:ref/payment/clear',
  wrap(async (req, res, next) => {
    const updated = await patients.setPayment(req.params.ref, {});
    if (!updated) return next();
    res.redirect(303, `/admin/patients/${updated.ref}?flash=payment-defaults#payment`);
  })
);

/* ---- bills --------------------------------------------------------- */

router.post(
  '/patients/:ref/bills',
  wrap(async (req, res, next) => {
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();
    const number = await patients.nextBillNumber();
    const result = patients.validateBill(req.body, number);
    if (!result.ok) {
      return res.status(422).render('admin/patient', {
        title: `${patient.first} ${patient.last} · ${patient.ref}`,
        patient,
        notices: [],
        totals: patients.patientTotals(patient, todayISO()),
        today: todayISO(),
        errors: { bill: result.errors },
        openPane: 'bill',
        billValues: req.body
      });
    }
    await patients.addBill(patient.ref, result.data);
    res.redirect(303, `/admin/patients/${patient.ref}?flash=bill#billing`);
  })
);

router.post(
  '/patients/:ref/bills/:number/payments',
  wrap(async (req, res, next) => {
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();
    const result = patients.validatePayment(req.body);
    if (!result.ok) {
      return res.status(422).render('admin/patient', {
        title: `${patient.first} ${patient.last} · ${patient.ref}`,
        patient,
        notices: [],
        totals: patients.patientTotals(patient, todayISO()),
        today: todayISO(),
        errors: { payment: result.errors },
        openPane: 'billing'
      });
    }
    const out = await patients.addPayment(patient.ref, req.params.number, result.data);
    if (!out) return next();
    // A staff-recorded payment settles any matching "I have paid" claim.
    await store.paymentNotices.removeForBill(patient.ref, req.params.number);
    res.redirect(303, `/admin/patients/${patient.ref}?flash=payment#billing`);
  })
);

router.get(
  '/patients/:ref/bills/:number',
  wrap(async (req, res, next) => {
    const patient = await patients.find(req.params.ref);
    if (!patient) return next();
    const bill = patients.findBill(patient, req.params.number);
    if (!bill) return next();
    res.render('admin/invoice', {
      title: `${bill.number} · ${patient.first} ${patient.last}`,
      patient,
      bill,
      totals: patients.billTotals(bill, todayISO()),
      today: todayISO(),
      print: req.query.print === '1'
    });
  })
);

/* ---- JSON API (handy for a future front-desk app) ------------------ */

router.get(
  '/api/patients',
  wrap(async (req, res) => {
    const rows = await patients.search(String(req.query.q || ''));
    res.json({
      ok: true,
      count: rows.length,
      patients: rows.map((p) => ({
        ref: p.ref,
        name: `${p.first} ${p.last}`,
        dob: p.dob,
        status: p.status,
        conditions: p.conditions.length,
        reports: p.reports.length,
        balance: patients.patientTotals(p).balance
      }))
    });
  })
);

router.get(
  '/api/patients/:ref',
  wrap(async (req, res, next) => {
    const patient = await patients.find(req.params.ref);
    if (!patient) return res.status(404).json({ ok: false, message: 'Patient not found.' });
    res.json({
      ok: true,
      patient,
      totals: patients.patientTotals(patient),
      bills: (patient.bills || []).map((b) => ({ number: b.number, ...patients.billTotals(b) }))
    });
  })
);

module.exports = router;
void crypto;

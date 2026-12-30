'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');

const { icon } = require('./lib/icons');
const catalog = require('./lib/catalog');
const storybook = require('./lib/stories');
const store = require('./lib/store');
const patientRecords = require('./lib/patients');
const adminRoutes = require('./lib/routes-admin');
const trackRoutes = require('./lib/routes-track');
const { validateAppointment, validateContact, todayISO, prettyDate } = require('./lib/validate');

const PORT = process.env.PORT === undefined ? 3000 : Number(process.env.PORT);
const HOST = process.env.HOST || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';
const TZ = process.env.HOSPITAL_TZ || 'America/Chicago'; // Round Rock, TX

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.locals.smartsuppKey = process.env.SMARTSUPP_KEY || '';

/* ------------------------------------------------------------------ *
 * Middleware
 * ------------------------------------------------------------------ */

app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: false, limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: IS_PROD ? '7d' : 0 }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'translator=(self)');
  // No frame-ancestors / X-Frame-Options on purpose: the site must stay embeddable.
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: https://*.smartsuppcdn.com; style-src 'self' 'unsafe-inline' https://*.smartsuppcdn.com; script-src 'self' https://*.smartsuppchat.com https://*.smartsuppcdn.com; connect-src 'self' https://*.smartsupp.com https://*.smartsuppchat.com https://*.smartsuppcdn.com wss://*.smartsupp.com; font-src 'self' https://*.smartsuppcdn.com; media-src 'self' https://*.smartsuppcdn.com; frame-src 'self' https://*.smartsupp.com https://*.smartsuppchat.com https://*.smartsuppcdn.com; form-action 'self'; base-uri 'self'"
  );
  next();
});

/**
 * Anonymous patient identity: a random cookie lets each visitor see only their
 * own appointment requests without requiring an account. Swap for real auth later.
 */
function patientId(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  let id = cookies.crm_pid;
  if (!id || !/^[a-f0-9-]{36}$/i.test(id)) {
    id = crypto.randomUUID();
    res.cookie('crm_pid', id, {
      httpOnly: true,
      sameSite: 'lax',
      secure: IS_PROD,
      maxAge: 1000 * 60 * 60 * 24 * 365
    });
  }
  req.patientId = id;
  next();
}

function parseCookies(header = '') {
  return header.split(';').reduce((out, pair) => {
    const idx = pair.indexOf('=');
    if (idx > -1) {
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      try {
        out[name] = decodeURIComponent(value);
      } catch {
        // Ignore malformed percent escapes instead of failing every request.
        out[name] = value;
      }
    }
    return out;
  }, {});
}

/** Simple fixed-window limiter to keep form spam off the public endpoints. */
function rateLimit({ windowMs = 10 * 60 * 1000, max = 20, message = 'Too many requests. Please try again in a few minutes.' } = {}) {
  const hits = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, times] of hits) {
      const fresh = times.filter((t) => now - t < windowMs);
      if (fresh.length) hits.set(key, fresh);
      else hits.delete(key);
    }
  }, windowMs).unref();

  const limiter = (req, res, next) => {
    const now = Date.now();
    const key = req.ip || 'unknown';
    const times = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (times.length >= max) {
      res.status(429);
      if (req.is('application/json')) return res.json({ ok: false, message });
      return res.render('error', { active: '', title: 'Slow down', status: 429, message });
    }
    times.push(now);
    hits.set(key, times);
    next();
  };
  limiter.stop = () => clearInterval(sweep);
  return limiter;
}

const writeLimiter = rateLimit({ max: 25 });

/* ------------------------------------------------------------------ *
 * View helpers (available to every template)
 * ------------------------------------------------------------------ */

app.use((req, res, next) => {
  res.locals.icon = icon;
  res.locals.deptName = catalog.deptName;
  res.locals.prettyDate = prettyDate;
  res.locals.today = todayISO(TZ);
  res.locals.year = new Date().getFullYear();
  res.locals.phone = { er: '(512) 555-0142', desk: '(512) 555-0177', erHref: '+15125550142', deskHref: '+15125550177' };
  res.locals.address = { line1: '1420 W. Cedar Ridge Blvd', line2: 'Round Rock, TX 78664' };
  res.locals.storeKind = store.backend; // 'postgres' | 'json'
  res.locals.errors = {};
  res.locals.values = {};
  res.locals.booked = null;
  res.locals.active = '';
  next();
});

app.use(patientId);

/* ------------------------------------------------------------------ *
 * Pages
 * ------------------------------------------------------------------ */

app.get('/', (req, res) => {
  res.render('home', {
    active: '/',
    title: 'Cedar Ridge Medical Center — Round Rock, TX',
    description:
      'Cedar Ridge Medical Center in Round Rock, TX. 24/7 emergency care, 18 specialty departments, and easy online appointment booking.',
    departments: catalog.DEPARTMENTS,
    doctors: catalog.DOCTORS.slice(0, 4),
    stories: storybook.pick(6),
    storyCount: storybook.count
  });
});

app.get('/departments', (req, res) => {
  res.render('departments', {
    active: '/departments',
    title: 'Clinical Departments · Cedar Ridge Medical Center',
    description: 'Eighteen specialty services under one roof in Round Rock, Texas.',
    departments: catalog.DEPARTMENTS
  });
});

app.get('/doctors', (req, res) => {
  const requested = String(req.query.dept || 'all');
  const activeDept = requested !== 'all' && catalog.deptById(requested) ? requested : 'all';
  const doctors = activeDept === 'all' ? catalog.DOCTORS : catalog.doctorsForDept(activeDept);
  res.render('doctors', {
    active: '/doctors',
    title: 'Find a Doctor · Cedar Ridge Medical Center',
    description: 'Browse board-certified physicians and book directly into their next available appointment.',
    departments: catalog.DEPARTMENTS,
    doctors,
    activeDept
  });
});

function appointmentPage(req, res, extra = {}) {
  const deptParam = String(req.query.dept || '');
  const doctorParam = String(req.query.doctor || '');
  const dept = catalog.deptById(deptParam) ? deptParam : '';
  const values = {
    dept,
    doctor: doctorParam,
    date: todayISO(TZ),
    ...extra.values
  };
  res.render('appointments', {
    active: '/appointments',
    title: 'Book an Appointment · Cedar Ridge Medical Center',
    description: 'Request an appointment online at Cedar Ridge Medical Center in Round Rock, TX.',
    departments: catalog.DEPARTMENTS,
    timeSlots: catalog.TIME_SLOTS,
    patientTypes: catalog.PATIENT_TYPES,
    doctors: catalog.doctorsForDept(dept),
    values,
    errors: extra.errors || {},
    booked: extra.booked || null
  });
}

app.get('/appointments', async (req, res) => {
  let booked = null;
  const ref = String(req.query.booked || '');
  if (ref) {
    const rows = await store.appointments.all();
    booked = rows.find((r) => r.ref === ref && r.patientId === req.patientId) || null;
  }
  appointmentPage(req, res, { booked });
});

/** No-JavaScript fallback: plain form post, then an event-consistent redirect. */
app.post('/appointments', writeLimiter, async (req, res) => {
  const result = validateAppointment(req.body);
  if (!result.ok) {
    return appointmentPage(req, res.status(422), {
      errors: result.errors,
      values: { ...req.body, date: result.data.date, dept: result.data.dept }
    });
  }
  const record = {
    ...result.data,
    ref: store.newReference(),
    patientId: req.patientId,
    status: 'requested',
    createdAt: new Date().toISOString()
  };
  await store.appointments.insert(record);
  res.redirect(303, `/appointments?booked=${encodeURIComponent(record.ref)}`);
});

app.get('/stories', (req, res) => {
  res.render('stories', {
    active: '/stories',
    title: 'Patient Stories · Cedar Ridge Medical Center',
    description: 'Ten stories from patients treated at Cedar Ridge Medical Center in Round Rock, TX.',
    stories: storybook.STORIES.slice(1),
    featured: storybook.featured,
    count: storybook.count
  });
});

app.get('/patient-info', (req, res) => {
  res.render('patient-info', {
    active: '/patient-info',
    title: 'Patient Info & First Visit · Cedar Ridge Medical Center',
    description: "What to bring, where to park, visiting hours and practical information for your first visit."
  });
});

app.get('/insurance', (req, res) => {
  res.render('insurance', {
    active: '/insurance',
    title: 'Billing & Insurance · Cedar Ridge Medical Center',
    description: 'Accepted insurance plans, typical self-pay costs, payment plans and financial assistance.'
  });
});

app.get('/about', (req, res) => {
  res.render('about', {
    active: '/about',
    title: 'About Us · Cedar Ridge Medical Center',
    description: 'Our history, leadership and facilities — a physician-led community hospital in Round Rock since 2009.'
  });
});

app.get('/contact', (req, res) => {
  res.render('contact', {
    active: '/contact',
    title: 'Contact Us · Cedar Ridge Medical Center',
    description: 'Address, phone numbers, opening hours and directions for Cedar Ridge Medical Center.',
    subjects: catalog.CONTACT_SUBJECTS,
    sent: req.query.sent === '1'
  });
});

app.post('/contact', writeLimiter, async (req, res) => {
  const result = validateContact(req.body);
  if (!result.ok) {
    return res.status(422).render('contact', {
      active: '/contact',
      title: 'Contact Us · Cedar Ridge Medical Center',
      description: 'Address, phone numbers, opening hours and directions for Cedar Ridge Medical Center.',
      subjects: catalog.CONTACT_SUBJECTS,
      values: req.body,
      sent: false,
      errors: result.errors
    });
  }
  await store.messages.insert({
    ...result.data,
    id: store.newId(),
    patientId: req.patientId,
    createdAt: new Date().toISOString()
  });
  res.redirect(303, '/contact?sent=1');
});

/* ------------------------------------------------------------------ *
 * Staff console (/admin) + patient tracker (/track, /pay)
 * ------------------------------------------------------------------ */

app.use('/admin', adminRoutes);
app.use(trackRoutes);

/* ------------------------------------------------------------------ *
 * JSON API (used by the client-side booking flow)
 * ------------------------------------------------------------------ */

app.get('/api/appointments', async (req, res) => {
  const rows = await store.appointments.all();
  const mine = rows
    .filter((r) => r.patientId === req.patientId)
    .slice(0, 25)
    .map((r) => ({
      ref: r.ref,
      dept: r.dept,
      deptLabel: r.deptLabel,
      doctor: r.doctor,
      date: r.date,
      dateLabel: prettyDate(r.date),
      time: r.time,
      status: r.status,
      name: r.name,
      createdAt: r.createdAt
    }));
  res.json({ ok: true, count: mine.length, appointments: mine });
});

app.post('/api/appointments', writeLimiter, async (req, res) => {
  const result = validateAppointment(req.body);
  if (!result.ok) {
    return res.status(422).json({ ok: false, errors: result.errors, today: result.today });
  }
  const record = {
    ...result.data,
    ref: store.newReference(),
    patientId: req.patientId,
    status: 'requested',
    createdAt: new Date().toISOString()
  };
  await store.appointments.insert(record);
  res.status(201).json({
    ok: true,
    appointment: {
      ref: record.ref,
      dept: record.dept,
      deptLabel: record.deptLabel,
      doctor: record.doctor,
      date: record.date,
      dateLabel: prettyDate(record.date),
      time: record.time,
      name: record.name,
      phone: record.phone,
      status: record.status
    }
  });
});

app.delete('/api/appointments/:ref', async (req, res) => {
  const ref = String(req.params.ref || '');
  if (!/^CRM-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(ref)) {
    return res.status(400).json({ ok: false, message: 'Invalid reference.' });
  }
  const rows = await store.appointments.all();
  const owned = rows.some((r) => r.ref === ref && r.patientId === req.patientId);
  if (!owned) return res.status(404).json({ ok: false, message: 'Appointment not found.' });
  await store.appointments.remove(ref, req.patientId);
  res.json({ ok: true, ref });
});

app.post('/api/contact', writeLimiter, async (req, res) => {
  const result = validateContact(req.body);
  if (!result.ok) return res.status(422).json({ ok: false, errors: result.errors });
  await store.messages.insert({
    ...result.data,
    id: store.newId(),
    patientId: req.patientId,
    createdAt: new Date().toISOString()
  });
  res.status(201).json({ ok: true });
});

app.get('/api/doctors', (req, res) => {
  const dept = String(req.query.dept || '');
  const list = catalog.doctorsForDept(catalog.deptById(dept) ? dept : '');
  res.json({
    ok: true,
    doctors: list.map((d) => ({ name: d.name, role: d.role, dept: d.dept, days: d.days }))
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    uptime: Math.round(process.uptime()),
    env: IS_PROD ? 'production' : 'development',
    store: store.backend
  });
});

/* ------------------------------------------------------------------ *
 * 404 + error handling
 * ------------------------------------------------------------------ */

app.use((req, res) => {
  if (req.is('application/json') || req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, message: 'Not found.' });
  }
  res.status(404).render('error', {
    active: '',
    title: 'Page not found · Cedar Ridge Medical Center',
    status: 404,
    message: "We couldn't find that page. It may have moved."
  });
});

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  // A missing dependency should never look like a mystery crash.
  if (err.code === 'PDF_DEPENDENCY_MISSING') {
    console.warn('[pdf]', err.message);
    const message = 'PDF downloads need one setup step: run "npm install" in the project folder, then restart the server. Everything else on the site works.';
    if (req.is('application/json') || req.path.startsWith('/api/')) {
      return res.status(503).json({ ok: false, message });
    }
    return res.status(503).render('error', {
      active: '',
      title: 'PDF downloads unavailable · Cedar Ridge Medical Center',
      status: 503,
      message
    });
  }

  console.error('[error]', err);
  const status = err.status || 500;
  if (req.is('application/json') || req.path.startsWith('/api/')) {
    return res.status(status).json({ ok: false, message: 'Something went wrong on our side.' });
  }
  res.status(status).render('error', {
    active: '',
    title: 'Something went wrong · Cedar Ridge Medical Center',
    status,
    message: 'Something went wrong on our side. Please try again, or call reception.'
  });
});

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */

async function start() {
  await store.init();
  await patientRecords.init();

  if (!require('./lib/pdf').isAvailable()) {
    console.warn('[pdf] pdfkit is not installed — PDF downloads are disabled. Run "npm install" to enable them.');
  }
  const server = app.listen(PORT, HOST, () => {
    console.log(`Cedar Ridge Medical Center running at http://${HOST}:${PORT}  (${IS_PROD ? 'production' : 'development'})`);
    console.log(`Storage: ${store.USE_POSTGRES ? 'Postgres via DATABASE_URL' : 'JSON files in ./data (set DATABASE_URL for Neon)'}`);
  });
  return server;
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Failed to start:', err);
    process.exit(1);
  });
}

// Vercel's Express runtime expects the exported value itself to be the app.
// Keep start available for local tooling without wrapping the app in an object.
app.start = start;
module.exports = app;

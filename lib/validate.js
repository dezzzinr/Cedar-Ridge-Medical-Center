'use strict';

const { TIME_SLOTS, PATIENT_TYPES, CONTACT_SUBJECTS, deptById, DOCTORS } = require('./catalog');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** US phone: accepts (512) 555-0142, 512-555-0142, 5125550142, +1 512 555 0142 */
function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  const local = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  return local.length === 10 ? local : null;
}

function formatPhone(digits) {
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

function todayISO(tz = 'America/Chicago') {
  // Hospital local date, so "today" matches the date input regardless of server TZ.
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'
  });
  return fmt.format(new Date()); // en-CA => YYYY-MM-DD
}

function isISODate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

function prettyDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
  });
}

const clean = (v, max = 500) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Validate an appointment request.
 * Returns { ok, errors: {field: message}, data } — errors are keyed to form fields
 * so the client can highlight exactly what to fix.
 */
function validateAppointment(body = {}) {
  const errors = {};
  const today = todayISO();

  const name = clean(body.name, 120);
  if (name.length < 3) errors.name = 'Please enter your full name.';

  const phone = normalizePhone(body.phone);
  if (!phone) errors.phone = 'Enter a valid 10-digit phone number, e.g. (512) 555-0142.';

  const email = clean(body.email, 160);
  if (email && !EMAIL_RE.test(email)) errors.email = 'That email address looks incomplete.';

  const dept = clean(body.dept, 40);
  const department = deptById(dept);
  if (!department) errors.dept = 'Choose a department.';

  const doctorName = clean(body.doctor, 120);
  let doctor = '';
  if (doctorName) {
    const match = DOCTORS.find((d) => d.name === doctorName);
    if (!match) {
      errors.doctor = 'Choose a physician from the list.';
    } else if (department && match.dept !== department.id) {
      errors.doctor = `${match.name} does not practise in ${department.name}.`;
    } else {
      doctor = match.name;
    }
  }

  const date = clean(body.date, 10);
  if (!isISODate(date)) errors.date = 'Choose a preferred date.';
  else if (date < today) errors.date = 'Please choose today or a future date.';

  const time = clean(body.time, 12);
  if (!TIME_SLOTS.includes(time)) errors.time = 'Choose a preferred time.';

  const patient = clean(body.patient, 40);
  const patientType = PATIENT_TYPES.includes(patient) ? patient : PATIENT_TYPES[0];

  const reason = String(body.reason || '').trim().slice(0, 500);

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    data: {
      name,
      phone: phone ? formatPhone(phone) : '',
      phoneDigits: phone,
      email,
      patient: patientType,
      dept,
      deptLabel: department ? department.name : '',
      doctor: doctor || 'Any available physician',
      date,
      time,
      reason
    },
    today
  };
}

function validateContact(body = {}) {
  const errors = {};
  const name = clean(body.name, 120);
  if (name.length < 2) errors.cName = 'Please tell us your name.';

  const email = clean(body.email, 160);
  if (!EMAIL_RE.test(email)) errors.cEmail = 'Enter a valid email address.';

  const message = String(body.message || '').trim().slice(0, 2000);
  if (message.length < 10) errors.cMsg = 'Please add a little more detail (10+ characters).';

  const subjectRaw = clean(body.subject, 80);
  const subject = CONTACT_SUBJECTS.includes(subjectRaw) ? subjectRaw : CONTACT_SUBJECTS[0];

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    data: { name, email, subject, message }
  };
}

module.exports = {
  validateAppointment,
  validateContact,
  normalizePhone,
  formatPhone,
  todayISO,
  prettyDate,
  isISODate,
  EMAIL_RE
};

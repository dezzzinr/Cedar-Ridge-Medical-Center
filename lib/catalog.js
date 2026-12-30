'use strict';

/**
 * Clinical catalogue: departments, physicians and clinic time slots.
 * In a real deployment this would come from a database or an EHR integration;
 * everything else in the app reads from here so there is one source of truth.
 */

const DEPARTMENTS = [
  {
    id: 'internal',
    name: 'Internal Medicine',
    icon: 'heart',
    blurb:
      'Primary care, diabetes, hypertension, infections and long-term adult conditions managed by board-certified physicians.',
    chips: ['Walk-in', 'Mon–Sat'],
    tag: ''
  },
  {
    id: 'paeds',
    name: 'Pediatrics',
    icon: 'child',
    blurb:
      'Newborn checks, childhood immunizations, growth monitoring and 24-hour care for sick children.',
    chips: ['24/7', 'Immunizations'],
    tag: ''
  },
  {
    id: 'obgyn',
    name: 'Obstetrics & Gynecology',
    icon: 'mother',
    blurb:
      "Prenatal care, safe delivery, fertility assessment and women's health screening.",
    chips: ['24/7', 'Ultrasound on site'],
    tag: ''
  },
  {
    id: 'surgery',
    name: 'General Surgery',
    icon: 'scalpel',
    blurb:
      'Hernia repair, appendectomy, gallbladder surgery and outpatient procedures in modern operating suites.',
    chips: ['Same-day surgery', 'Robotic assist'],
    tag: ''
  },
  {
    id: 'ortho',
    name: 'Orthopedics',
    icon: 'bone',
    blurb:
      'Fracture care, joint replacement, sports injuries and physical therapy-led rehabilitation.',
    chips: ['X-ray', 'Physical therapy'],
    tag: ''
  },
  {
    id: 'cardio',
    name: 'Cardiology',
    icon: 'heart',
    blurb:
      'ECG, echocardiography, stress testing and management of chest pain, arrhythmia and heart failure.',
    chips: ['ECG', 'Echo'],
    tag: ''
  },
  {
    id: 'diagnostics',
    name: 'Diagnostics & Imaging',
    icon: 'flask',
    blurb:
      'Blood work, microbiology, X-ray, ultrasound and CT, with most results ready the same day.',
    chips: ['Same day', 'CT & MRI'],
    tag: 'Open 7 AM'
  },
  {
    id: 'emergency',
    name: 'Emergency Department',
    icon: 'shield',
    blurb:
      'Triage, resuscitation, trauma care and observation bays staffed around the clock, every day.',
    chips: ['24/7', 'Ambulance bay'],
    tag: 'Walk-in'
  }
];

const DOCTORS = [
  { name: 'Dr. Amanda Reyes', role: 'Cardiologist', dept: 'cardio', initials: 'AR', years: 14, days: 'Mon, Wed, Fri', fee: '$150' },
  { name: 'Dr. Marcus Whitfield', role: 'General Surgeon', dept: 'surgery', initials: 'MW', years: 18, days: 'Tue, Thu', fee: '$210' },
  { name: 'Dr. Priya Natarajan', role: 'Pediatrician', dept: 'paeds', initials: 'PN', years: 11, days: 'Mon–Fri', fee: '$135' },
  { name: 'Dr. Daniel Brooks', role: 'Internal Medicine Physician', dept: 'internal', initials: 'DB', years: 9, days: 'Mon, Tue, Sat', fee: '$135' },
  { name: 'Dr. Elena Vasquez', role: 'Obstetrician–Gynecologist', dept: 'obgyn', initials: 'EV', years: 16, days: 'Mon, Wed, Sat', fee: '$190' },
  { name: 'Dr. James Okafor', role: 'Orthopedic Surgeon', dept: 'ortho', initials: 'JO', years: 12, days: 'Tue, Thu, Fri', fee: '$190' },
  { name: 'Dr. Sarah Kim', role: 'Hematologist–Oncologist', dept: 'internal', initials: 'SK', years: 8, days: 'Wed, Fri', fee: '$150' },
  { name: 'Dr. Luis Herrera', role: 'Emergency Physician', dept: 'emergency', initials: 'LH', years: 10, days: 'Rotating · 24/7', fee: 'Covered' },
  { name: 'Dr. Rachel Bennett', role: 'Pediatrician', dept: 'paeds', initials: 'RB', years: 7, days: 'Tue, Thu, Sat', fee: '$135' }
];

const TIME_SLOTS = [
  '8:00 AM', '8:30 AM', '9:00 AM', '9:30 AM', '10:00 AM', '10:30 AM',
  '11:00 AM', '11:30 AM', '12:00 PM', '1:00 PM', '1:30 PM', '2:00 PM',
  '2:30 PM', '3:00 PM', '3:30 PM', '4:00 PM', '4:30 PM', '5:00 PM'
];

const PATIENT_TYPES = [
  'New patient',
  'Returning patient',
  'Medicare',
  'Medicaid',
  'Commercial insurance',
  'Self-pay'
];

const CONTACT_SUBJECTS = [
  'General inquiry',
  'Appointment follow-up',
  'Medical records request',
  'Billing or insurance question',
  'Compliment or complaint'
];

const deptById = (id) => DEPARTMENTS.find((d) => d.id === id) || null;
const deptName = (id) => (deptById(id) || {}).name || 'General';
const doctorsForDept = (id) => (id ? DOCTORS.filter((d) => d.dept === id) : DOCTORS.slice());

module.exports = {
  DEPARTMENTS,
  DOCTORS,
  TIME_SLOTS,
  PATIENT_TYPES,
  CONTACT_SUBJECTS,
  deptById,
  deptName,
  doctorsForDept
};

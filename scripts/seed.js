'use strict';

/**
 * Seed three demo patients (conditions, reports, invoices, a payment) so the
 * staff console and the patient tracker have something to show.
 *
 *   npm run seed          # only runs when the store is empty
 *   npm run seed -- --force
 *
 * All names, numbers and clinical details are fictional.
 */

const patients = require('../lib/patients');
const store = require('../lib/store');

const PEOPLE = [
  {
    patient: {
      first: 'Amelia',
      last: 'Ortiz',
      dob: '1978-04-12',
      sex: 'Female',
      phone: '5125550188',
      email: 'amelia.ortiz@example.com',
      address: { line1: '88 Pecan Grove Rd', city: 'Round Rock', state: 'TX', zip: '78664' },
      insurance: { provider: 'Blue Cross Blue Shield', memberId: 'BCS-99120' },
      allergies: 'Penicillin',
      photo: '/images/patients/amelia.jpg',
      notes: 'Prefers afternoon appointments.'
    },
    conditions: [
      { name: 'Type 2 diabetes', icd: 'E11.9', status: 'monitoring', notedOn: '2026-11-02', doctor: 'Dr. Reyes', notes: 'Metformin 500 mg twice daily. A1c review in three months.' },
      { name: 'Seasonal asthma', icd: 'J45.20', status: 'active', notedOn: '2026-03-18', doctor: 'Dr. Natarajan', notes: 'Albuterol inhaler as needed; avoid spring pollen exposure.' }
    ],
    reports: [
      { title: 'Chest X-ray, two views', type: 'Imaging', performedOn: '2026-12-01', doctor: 'Dr. Whitfield', summary: 'No acute cardiopulmonary abnormality. Heart size normal.', status: 'final' },
      { title: 'Comprehensive metabolic panel', type: 'Laboratory', performedOn: '2026-12-01', doctor: 'Dr. Brooks', summary: 'Glucose 138 mg/dL (high). eGFR normal. Potassium 4.1 mmol/L.', status: 'final' }
    ],
    bill: {
      dueOn: '2027-01-20',
      notes: 'Insurance processed 2026-12-10. Patient responsibility shown below.',
      adjustment: { desc: 'Insurance adjustment', amount: 6000 },
      items: [
        { desc: 'Emergency department visit, level 3', code: '99284', qty: 1, unitPrice: 65000 },
        { desc: 'Chest X-ray, single view', code: '71045', qty: 2, unitPrice: 9500 },
        { desc: 'Comprehensive metabolic panel', code: '80053', qty: 1, unitPrice: 4500 }
      ]
    },
    payment: { amount: 30000, method: 'Bank transfer', paidOn: '2026-12-18', reference: 'ACH-88121' }
  },
  {
    patient: {
      first: 'Harold',
      last: 'Whitaker',
      dob: '1954-09-30',
      sex: 'Male',
      phone: '5125550143',
      email: 'h.whitaker@example.com',
      address: { line1: '512 Sun City Blvd', city: 'Sun City', state: 'TX', zip: '78626' },
      insurance: { provider: 'Medicare', memberId: 'MC-4471902' },
      allergies: 'None recorded',
      photo: '/images/patients/harold.jpg',
      notes: ''
    },
    conditions: [
      { name: 'Atrial fibrillation', icd: 'I48.91', status: 'active', notedOn: '2026-06-11', doctor: 'Dr. Brooks', notes: 'Apixaban 5 mg twice daily. Rhythm controlled on metoprolol.' },
      { name: 'Hypertension', icd: 'I10', status: 'monitoring', notedOn: '2025-02-04', doctor: 'Dr. Brooks', notes: 'Home readings averaging 132/84.' }
    ],
    reports: [
      { title: '12-lead ECG', type: 'Cardiology', performedOn: '2026-11-20', doctor: 'Dr. Brooks', summary: 'Normal sinus rhythm with occasional premature atrial complexes.', status: 'final' }
    ],
    bill: {
      dueOn: '2027-01-05',
      notes: 'Medicare part B. Secondary coverage on file.',
      items: [
        { desc: 'Cardiology consultation', code: '99244', qty: 1, unitPrice: 21000 },
        { desc: '12-lead ECG with interpretation', code: '93000', qty: 1, unitPrice: 8500 }
      ]
    }
  },
  {
    patient: {
      first: 'Priya',
      last: 'Raman',
      dob: '1993-01-22',
      sex: 'Female',
      phone: '5125550161',
      email: 'priya.raman@example.com',
      address: { line1: '17 Live Oak Ct', city: 'Cedar Park', state: 'TX', zip: '78613' },
      insurance: { provider: 'Aetna', memberId: 'AET-771204' },
      allergies: 'Latex',
      photo: '/images/patients/priya.jpg',
      notes: ''
    },
    conditions: [
      { name: 'Iron-deficiency anaemia', icd: 'D50.9', status: 'resolved', notedOn: '2026-02-14', doctor: 'Dr. Vasquez', notes: 'Resolved after six weeks of oral iron; ferritin now 42 ng/mL.' }
    ],
    reports: [
      { title: 'Complete blood count', type: 'Laboratory', performedOn: '2026-11-09', doctor: 'Dr. Vasquez', summary: 'Haemoglobin 13.4 g/dL. Ferritin 42 ng/mL. No further action.', status: 'final' }
    ],
    bill: {
      dueOn: '2026-12-01',
      notes: 'Paid in full at the front desk.',
      items: [
        { desc: 'Obstetrics ultrasound, follow-up', code: '76816', qty: 1, unitPrice: 28000 },
        { desc: 'Complete blood count', code: '85025', qty: 1, unitPrice: 4500 }
      ]
    },
    payment: { amount: 32500, method: 'Card', paidOn: '2026-11-09', reference: 'CARD-4417' }
  }
];

async function main() {
  const force = process.argv.includes('--force');
  await store.init();
  await patients.init();

  const existing = await patients.all();
  if (existing.length && !force) {
    console.log(
      `The ${require('../lib/data').kind === 'postgres' ? 'database' : 'JSON store'} already has ` +
        `${existing.length} record(s) — nothing to do.`
    );
    console.log('Run "npm run seed -- --force" to add the demo patients anyway.');
    return;
  }

  for (const person of PEOPLE) {
    const created = await patients.create(person.patient);
    for (const c of person.conditions) {
      await patients.addCondition(created.ref, {
        id: require('node:crypto').randomUUID(),
        createdAt: new Date().toISOString(),
        ...c
      });
    }
    for (const r of person.reports) {
      await patients.addReport(created.ref, {
        id: require('node:crypto').randomUUID(),
        createdAt: new Date().toISOString(),
        ...r
      });
    }

    const number = await patients.nextBillNumber();
    const bill = {
      id: require('node:crypto').randomUUID(),
      number,
      issuedOn: require('../lib/validate').todayISO(),
      dueOn: person.bill.dueOn || null,
      items: person.bill.items.map((it) => ({ id: require('node:crypto').randomUUID(), ...it })),
      adjustments: person.bill.adjustment ? [{ id: require('node:crypto').randomUUID(), ...person.bill.adjustment }] : [],
      payments: [],
      notes: person.bill.notes || '',
      createdBy: 'seed',
      createdAt: new Date().toISOString()
    };
    await patients.addBill(created.ref, bill);

    if (person.payment) {
      await patients.addPayment(created.ref, number, {
        id: require('node:crypto').randomUUID(),
        recordedAt: new Date().toISOString(),
        ...person.payment
      });
    }

    console.log(`${created.ref}  ${created.first} ${created.last}  →  ${number}`);
  }

  console.log('\nTry it:');
  console.log('  Staff console  http://localhost:3000/admin   (password: cedarridge)');
  console.log('  Patient side   http://localhost:3000/track');
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { main, PEOPLE };

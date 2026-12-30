'use strict';

/**
 * Where patients send money, and how.
 *
 * IMPORTANT: the account numbers below are Stripe's published test values.
 * Replace them with your real bank details before taking live payments, and
 * keep them out of source control (read from env in production).
 */

const BANK = {
  accountName: process.env.BANK_ACCOUNT_NAME || 'Cedar Ridge Medical Center PLLC',
  bankName: process.env.BANK_NAME || 'Frost Bank',
  bankAddress: process.env.BANK_ADDRESS || '401 Congress Ave, Austin, TX 78701',
  accountNumber: process.env.BANK_ACCOUNT_NUMBER || '000123456789',
  routingNumber: process.env.BANK_ROUTING_NUMBER || '110000000',
  accountType: 'Business checking (ACH)',
  swift: process.env.BANK_SWIFT || 'FRSTUS44XXX',
  isDemo: !process.env.BANK_ACCOUNT_NUMBER
};

const MAILING = {
  name: 'Cedar Ridge Medical Center — Patient Financial Services',
  line1: '1420 W. Cedar Ridge Blvd',
  line2: 'Round Rock, TX 78664'
};

const METHODS = [
  {
    id: 'transfer',
    title: 'Bank transfer (ACH)',
    blurb: 'Copy the account and routing numbers below into your bank app, then send the exact balance.',
    eta: 'Posts in 1–2 business days'
  },
  {
    id: 'card',
    title: 'Card by phone',
    blurb: 'Call Patient Financial Services on (512) 555-0177, Monday to Friday, 8 a.m. – 6 p.m. Central.',
    eta: 'Same day'
  },
  {
    id: 'inperson',
    title: 'In person',
    blurb: 'Cash, check or card at the billing office on the ground floor, next to the main lobby.',
    eta: 'Same day'
  },
  {
    id: 'check',
    title: 'Check by mail',
    blurb: 'Make the check payable to Cedar Ridge Medical Center and write your patient reference on the back.',
    eta: '5–7 business days'
  }
];

/**
 * Payment details for one patient: anything an admin saved on the chart wins,
 * everything left blank falls back to the hospital-wide defaults above.
 */
function resolvePayment(patient) {
  const custom = (patient && patient.payment) || {};
  const val = (key) => String(custom[key] || '').trim();
  const firstSet = (...keys) => keys.map(val).find(Boolean) || '';

  const cityStateZip = [val('city'), [val('state'), val('zip')].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');

  const customLines = [val('line1'), val('line2'), cityStateZip].filter(Boolean);
  const hasCustomAddress = customLines.length > 0 || Boolean(val('name'));

  const bank = {
    accountName: firstSet('accountName') || BANK.accountName,
    bankName: firstSet('bankName') || BANK.bankName,
    bankAddress: BANK.bankAddress,
    accountNumber: firstSet('accountNumber') || BANK.accountNumber,
    routingNumber: firstSet('routingNumber') || BANK.routingNumber,
    accountType: BANK.accountType,
    swift: BANK.swift,
    isDemo: !process.env.BANK_ACCOUNT_NUMBER && !val('accountNumber')
  };

  return {
    isCustom: Boolean(
      hasCustomAddress ||
        val('bankName') ||
        val('accountName') ||
        val('accountNumber') ||
        val('routingNumber') ||
        val('note')
    ),
    note: val('note'),
    address: {
      name: firstSet('name') || MAILING.name,
      lines: hasCustomAddress ? customLines : [MAILING.line1, MAILING.line2]
    },
    bank
  };
}

/** The exact string a patient must put in the transfer description. */
function transferReference(patient, bill) {
  return `${patient.ref} ${bill.number}`;
}

module.exports = { BANK, MAILING, METHODS, transferReference, resolvePayment };

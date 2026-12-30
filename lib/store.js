'use strict';

/**
 * Website form storage (appointment requests, contact messages) and the
 * patient payment notices raised from the pay page.
 *
 * Thin facade over lib/data: Postgres when DATABASE_URL is set, JSON files
 * otherwise. The route code keeps its familiar all() / insert() / remove()
 * vocabulary.
 */

const crypto = require('node:crypto');

const data = require('./data');

const backend = data.backend;

const DATA_DIR = backend.DATA_DIR || null; // null when running on Postgres

const newId = () => crypto.randomUUID();

/** Human-friendly booking reference, e.g. CRM-7KQ2-4821 */
function newReference() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (n) =>
    Array.from({ length: n }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
  return `CRM-${pick(4)}-${pick(4)}`;
}

const appointments = {
  all: () => backend.listAppointments(),
  insert: (record) => backend.insertAppointment(record),
  remove: (ref, patientId) => backend.removeAppointment(ref, patientId)
};

const messages = {
  all: () => backend.listMessages(),
  insert: (record) => backend.insertMessage(record)
};

const paymentNotices = {
  list: (filters) => backend.listNotices(filters),
  all: () => backend.listNotices({}),
  insert: (record) => backend.insertNotice(record),
  removeForBill: (patientRef, billNumber) => backend.removeNoticesForBill(patientRef, billNumber)
};

const init = () => backend.init();

module.exports = {
  appointments,
  messages,
  paymentNotices,
  init,
  newId,
  newReference,
  DATA_DIR,
  backend: data.kind,
  USE_POSTGRES: data.USE_POSTGRES
};

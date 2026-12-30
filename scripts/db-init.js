'use strict';

/**
 * Create the schema in whatever DATABASE_URL points at (Neon, RDS, local).
 *
 *   npm run db:init              # apply db/schema.sql + verify
 *   npm run db:init -- --seed    # …then load the three demo patients
 *   npm run db:reset             # DROP every table first (destructive!)
 *
 * Every statement in db/schema.sql is IF NOT EXISTS, so this is safe to re-run.
 */

const fs = require('node:fs/promises');
const path = require('node:path');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env (or export it) first.');
  process.exit(1);
}

const db = require('../lib/db');

const SCHEMA_FILE = path.join(__dirname, '..', 'db', 'schema.sql');

const DROP_SQL = `
  drop table if exists payments, bill_adjustments, bill_items, bills,
                       payment_notices, reports, conditions, patients,
                       appointments, contact_messages cascade;
  drop sequence if exists bill_number_seq cascade;
`;

async function main() {
  const args = process.argv.slice(2);

  const info = await db.init();
  console.log(`Connected to ${info.db}`);

  if (args.includes('--reset')) {
    if (!args.includes('--yes')) {
      console.error('Refusing to drop tables without --yes.  npm run db:reset -- --yes');
      process.exit(1);
    }
    console.log('Dropping existing tables…');
    await db.query(DROP_SQL);
  }

  const sql = await fs.readFile(SCHEMA_FILE, 'utf8');
  await db.query(sql);
  console.log('Schema applied (db/schema.sql)');

  const ready = await db.schemaReady();
  if (!ready) throw new Error('Schema did not apply — patients table is missing.');

  const counts = await db.query(`
    select
      (select count(*) from patients)      as patients,
      (select count(*) from conditions)    as conditions,
      (select count(*) from reports)       as reports,
      (select count(*) from bills)         as bills,
      (select count(*) from payments)      as payments,
      (select count(*) from appointments)  as appointments
  `);
  const c = counts.rows[0];
  console.log(
    `Tables ready — patients: ${c.patients}, conditions: ${c.conditions}, reports: ${c.reports}, ` +
      `bills: ${c.bills}, payments: ${c.payments}, appointments: ${c.appointments}`
  );

  if (args.includes('--seed')) {
    console.log('\nSeeding demo patients…');
    const { main: seed } = require('./seed');
    await seed();
  }

  await db.close();
}

main().catch((err) => {
  console.error('db:init failed —', err.message);
  process.exit(1);
});

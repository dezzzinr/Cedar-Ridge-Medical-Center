-- ============================================================================
--  Cedar Ridge Medical Center — Postgres schema
--  Target: Neon (Postgres 15+) or any managed Postgres
--  Run with:  npm run db:init
--  Safe to run repeatedly (everything is IF NOT EXISTS).
-- ============================================================================

create extension if not exists pgcrypto;   -- gen_random_uuid()

-- Invoice numbers: INV-<year>-<sequence>. Starts at 1001 so they look like an
-- existing billing system rather than demo data starting at 1.
create sequence if not exists bill_number_seq start 1001;

-- ---------------------------------------------------------------------------
--  Patients
-- ---------------------------------------------------------------------------
create table if not exists patients (
  ref                  text primary key,                 -- PT-4F7K-2M9Q
  first_name           text not null,
  last_name            text not null,
  dob                  date not null,
  sex                  text not null default 'Not recorded',
  phone                text not null,                    -- 10 digits, no formatting
  email                text,
  line1                text,
  city                 text,
  state                char(2),
  zip                  char(5),
  insurance_provider   text,
  insurance_member_id  text,
  allergies            text,
  photo                text,                              -- optional /images/… or https URL
  notes                text,
  -- per-patient payment / remittance details. Any blank field falls back to
  -- the hospital-wide defaults from the environment (see lib/billing.js).
  pay_name             text,
  pay_line1            text,
  pay_line2            text,
  pay_city             text,
  pay_state            char(2),
  pay_zip              char(5),
  pay_bank_name        text,
  pay_account_name     text,
  pay_account_number   text,
  pay_routing_number   text,
  pay_note             text,
  status               text not null default 'active'
                       check (status in ('active', 'discharged')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- existing databases: add columns if this schema was applied earlier
alter table patients add column if not exists photo text;
alter table patients add column if not exists pay_name text;
alter table patients add column if not exists pay_line1 text;
alter table patients add column if not exists pay_line2 text;
alter table patients add column if not exists pay_city text;
alter table patients add column if not exists pay_state char(2);
alter table patients add column if not exists pay_zip char(5);
alter table patients add column if not exists pay_bank_name text;
alter table patients add column if not exists pay_account_name text;
alter table patients add column if not exists pay_account_number text;
alter table patients add column if not exists pay_routing_number text;
alter table patients add column if not exists pay_note text;

create index if not exists patients_name_idx       on patients (lower(last_name), lower(first_name));
create index if not exists patients_phone_idx      on patients (phone);
create index if not exists patients_created_at_idx on patients (created_at desc);

-- ---------------------------------------------------------------------------
--  Clinical chart
-- ---------------------------------------------------------------------------
create table if not exists conditions (
  id          uuid primary key default gen_random_uuid(),
  patient_ref text not null references patients(ref) on delete cascade,
  name        text not null,
  icd         text,
  status      text not null default 'active'
              check (status in ('active', 'monitoring', 'resolved')),
  noted_on    date not null default current_date,
  doctor      text,
  notes       text,
  created_at  timestamptz not null default now()
);

create index if not exists conditions_patient_idx on conditions (patient_ref, noted_on desc, created_at desc);

create table if not exists reports (
  id           uuid primary key default gen_random_uuid(),
  patient_ref  text not null references patients(ref) on delete cascade,
  title        text not null,
  type         text not null default 'Laboratory'
               check (type in ('Laboratory','Imaging','Pathology','Cardiology','Discharge summary','Other')),
  performed_on date not null default current_date,
  doctor       text,
  summary      text,
  status       text not null default 'draft' check (status in ('draft', 'final')),
  created_at   timestamptz not null default now()
);

create index if not exists reports_patient_idx on reports (patient_ref, performed_on desc, created_at desc);

-- ---------------------------------------------------------------------------
--  Billing — all money is stored in integer cents
-- ---------------------------------------------------------------------------
create table if not exists bills (
  id          uuid primary key default gen_random_uuid(),
  patient_ref text not null references patients(ref) on delete cascade,
  number      text not null unique,                      -- INV-2026-1001
  issued_on   date not null default current_date,
  due_on      date,
  notes       text,
  created_by  text,
  created_at  timestamptz not null default now()
);

create index if not exists bills_patient_idx on bills (patient_ref, issued_on desc, created_at desc);

create table if not exists bill_items (
  id               uuid primary key default gen_random_uuid(),
  bill_id          uuid not null references bills(id) on delete cascade,
  description      text not null,
  code             text,
  qty              integer not null default 1 check (qty > 0),
  unit_price_cents integer not null default 0 check (unit_price_cents >= 0)
);

create index if not exists bill_items_bill_idx on bill_items (bill_id);

create table if not exists bill_adjustments (
  id           uuid primary key default gen_random_uuid(),
  bill_id      uuid not null references bills(id) on delete cascade,
  description  text not null default 'Adjustment',
  amount_cents integer not null default 0 check (amount_cents >= 0)
);

create index if not exists bill_adjustments_bill_idx on bill_adjustments (bill_id);

create table if not exists payments (
  id           uuid primary key default gen_random_uuid(),
  bill_id      uuid not null references bills(id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  method       text not null default 'Bank transfer',
  paid_on      date not null default current_date,
  reference    text,
  recorded_at  timestamptz not null default now()
);

create index if not exists payments_bill_idx on payments (bill_id);

-- Patient-submitted "I've paid this bill" claims, verified by staff.
create table if not exists payment_notices (
  id           uuid primary key default gen_random_uuid(),
  patient_ref  text not null references patients(ref) on delete cascade,
  bill_number  text not null,
  amount_cents integer not null default 0,
  method       text,
  payer_name   text,
  payer_phone  text,
  note         text,
  status       text not null default 'pending' check (status in ('pending', 'verified')),
  created_at   timestamptz not null default now()
);

create index if not exists payment_notices_patient_idx on payment_notices (patient_ref, status, created_at desc);

-- ---------------------------------------------------------------------------
--  Website forms
-- ---------------------------------------------------------------------------
create table if not exists appointments (
  ref          text primary key,                          -- CRM-7QK2-4821
  patient_id   uuid not null,                             -- anonymous browser cookie
  name         text not null,
  phone        text not null,
  phone_digits text not null,
  email        text,
  patient_type text,
  dept         text not null,
  dept_label   text,
  doctor       text,
  date         date not null,
  time         text not null,
  reason       text,
  status       text not null default 'requested',
  created_at   timestamptz not null default now()
);

create index if not exists appointments_patient_id_idx on appointments (patient_id, created_at desc);

create table if not exists contact_messages (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid,
  name        text not null,
  email       text not null,
  subject     text,
  message     text not null,
  created_at  timestamptz not null default now()
);

# Cedar Ridge Medical Center — Node.js hospital website

A server-rendered hospital website with a working appointment-booking API **and a
staff console for patient records, medical reports and billing**, plus a public
patient tracker so people can look up their record and pay their bill by bank transfer.
Built with **Node.js + Express + EJS**, no front-end framework, no CDN dependencies.
Runs on **Neon Postgres** (or any Postgres) when `DATABASE_URL` is set, and falls back to
a zero-setup JSON-file store when it isn't.

Round Rock, TX · US-localized content · responsive · accessible.

---

## Quick start

```bash
npm install
npm start          # http://localhost:3000 (JSON files — no database needed)
npm run dev        # same, with node --watch auto-reload
npm run seed       # optional: 3 demo patients, with conditions, reports and invoices
npm test           # 27 API/route tests + 4 Postgres tests (skipped unless TEST_DATABASE_URL)

# with Neon / Postgres
cp .env.example .env            # then paste your DATABASE_URL into .env
# set SMARTSUPP_KEY in .env to enable the site-wide live chat widget
npm run db:init                 # create the schema
npm run db:init -- --seed       # …and load three demo patients
node --env-file=.env server.js  # start against Postgres
```

Node 18+ (developed on Node 20). Runtime dependencies: `express`, `ejs` and `pg`.

### SmartSupp live chat

Set `SMARTSUPP_KEY` in `.env` to the website key from SmartSupp **Settings → Chat box → Chat code**. The widget is included from the shared page head, so it loads on public and staff pages. The key stays in server configuration and is not committed to the repository. SmartSupp remains disabled until a valid key is configured.

## Pages

| Route | What it is |
|---|---|
| `/` | Home — hero, quick actions, stats, departments, physicians, testimonials |
| `/departments` | All 18 specialty services |
| `/doctors` | Physician directory; filter via `?dept=paeds` (real URLs, shareable & bookmarkable) |
| `/appointments` | Booking form + "your requests" list |
| `/contact` | Phones, address, hours, map, contact form |
| `/patient-info` | First visit, what to bring, visiting hours, parking, practical FAQ |
| `/insurance` | Accepted plans, self-pay price table, billing steps, financial help |
| `/stories` | 10 patient stories with photography + feedback CTA |
| `/about` | Mission, timeline 2009–2026, leadership, photo tour |
| `/track` | **Patient tracker** — look up a record with a reference code |
| `/track/:ref` | Record summary: conditions, medical reports, bills (personal details masked) |
| `/pay/:ref/:invoice` | **Bill + payment page** — itemised bill, bank details to copy, payment notice form |
| `/track/:ref/reports/:id/pdf` | **Medical report as a branded PDF** (Inter/Plus Jakarta, hospital letterhead) |
| `/pay/:ref/:invoice/pdf` | **Invoice as a branded PDF** — charges, payments, balance, bank details |
| `/track/:ref/statement.pdf` | **Account statement PDF** — every invoice on the account with totals |
| `/admin` | **Staff console** — dashboard: balances, recent registrations, payment claims |
| `/admin/patients` | Patient list + search (name, reference code, phone) |
| `/admin/patients/new` | Register a patient → issues a reference code |
| `/admin/patients/:ref` | Patient chart: details, conditions, reports, invoices, payments, per-patient payment details |
| `/admin/patients/:ref/bills/:invoice` | Printable invoice sheet |
| `/nope` → 404 | Friendly error page |

## API

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/appointments` | Create request. `201` + reference, or `422` with per-field errors |
| `GET` | `/api/appointments` | This visitor's requests (cookie-scoped) |
| `DELETE` | `/api/appointments/:ref` | Cancel one of your own requests |
| `POST` | `/api/contact` | Contact message (`201` / `422`) |
| `GET` | `/api/doctors?dept=` | Physicians, optionally filtered by department |
| `GET` | `/api/track/:ref` | Public record lookup by reference code (masked) |
| `GET` | `/admin/api/patients?q=` | Staff: search patients (session required) |
| `GET` | `/admin/api/patients/:ref` | Staff: full record + balances (session required) |
| `GET` | `/api/health` | Liveness probe |

Both forms also work **without JavaScript**: they post to `/appointments` and `/contact`,
get validated server-side, and redirect with `303` to a confirmation page.

## How it's put together

```
server.js              Express app: routes, security headers, rate limiting, error handling
lib/catalog.js         Departments, physicians, time slots (single source of truth)
lib/validate.js        US phone/email/date validation + shared formatting
lib/store.js           Form storage facade (appointments, messages, payment notices)
lib/db.js              pg connection pool + DATE/SSL/Neon handling
lib/data/index.js      Backend switch: Postgres when DATABASE_URL is set, else JSON
lib/data/pg.js         Postgres queries: patients, chart, billing, forms
lib/data/json.js       Same interface, JSON files with atomic serialized writes
db/schema.sql          Tables, constraints, indexes, invoice-number sequence
lib/stories.js         Patient stories data (10 stories, 4 with portraits)
lib/patients.js        Patient records: conditions, reports, bills, money maths, validation
lib/billing.js         Bank details, payment methods, mailing address + per-patient resolution
lib/adminAuth.js       Staff sign-in: shared password → HMAC-signed HttpOnly cookie
lib/routes-admin.js    Staff console routes (register, file, invoice, take payment)
lib/routes-track.js    Public tracker + pay page routes
scripts/seed.js        Demo patient records (npm run seed / db:seed)
scripts/db-init.js     Apply db/schema.sql, verify, optionally seed (npm run db:init)
.env.example           Every environment variable, documented
lib/pdf.js             Branded PDFs (invoice, medical report, statement) via PDFKit
lib/icons.js           Inline SVG icon set (no icon font)
views/                 EJS templates: site partials + 13 pages + admin/ console views
public/css/styles.css  Hand-written CSS (custom properties, Grid, fluid type)
public/js/app.js       Progressive-enhancement JS: fetch booking, cancel, validation, nav
public/js/copy.js      Copy-to-clipboard + print buttons (bank details, reference codes)
public/images/         hero, care, emergency, maternity, pediatrics, imaging,
                       pharmacy, exterior, 4 story portraits + 3 demo patient photos
public/fonts/          Self-hosted Inter + Plus Jakarta Sans (variable woff2)
assets/fonts/          Latin-subset TTFs of the same two families for the PDFs
data/                  JSON-backend files (created on boot, gitignored; unused on Postgres)
tests/api.test.js      node:test smoke suite
```

**Request flow for a booking:** form → client validation (`public/js/app.js`) →
`POST /api/appointments` → server validation (`lib/validate.js`) → `lib/store.js`
appends to `data/appointments.json` → JSON response → confirmation card + refreshed list.

**Patient isolation:** each visitor gets a random `crm_pid` http-only cookie, so
requests are private per browser without accounts. Replace with real auth for production.

**Safety rails:** strict CSP, `nosniff`, referrer policy, HTML-escaped EJS output,
body-size limits, a per-IP rate limit on every write endpoint, server-side date and
physician/department validation, and references matched against the caller's cookie.

## Type, colour and documents

**Typefaces are self-hosted** — nothing is fetched from Google at runtime, which keeps
the strict CSP intact and the site fast on a hospital guest network:

| File | Role |
|---|---|
| `public/fonts/inter-latin*.woff2` | Body and UI text (`font-weight: 100 900`) |
| `public/fonts/pjs-latin*.woff2` | Headings and numerals (`font-weight: 200 800`) |
| `assets/fonts/*.ttf` | Latin-subset static weights used by PDFKit — the same two families |

To swap in a house typeface: replace the `@font-face` blocks at the top of
`public/css/styles.css` *and* the `registerFont` calls in `lib/pdf.js`, so on-screen and
printed documents stay in step.

**PDFs.** `lib/pdf.js` draws three documents on the hospital's letterhead with vector
logo, tinted tables and page furniture — US Letter, since everything else here is US:

| Function | Output |
|---|---|
| `invoicePdf({ patient, bill, totals })` | Invoice: charges, adjustments, payments received, balance, "How to pay" panel with bank details and the payment reference |
| `reportPdf({ patient, report })` | Medical report: patient strip, findings, signature block, draft/final wording |
| `statementPdf({ patient })` | Account statement: every invoice with billed/paid/balance totals |

They stream straight from the routes with `Content-Disposition: inline`, so a browser
shows them in its PDF viewer and the patient can save or print from there. Nothing is
written to disk. Links appear on the patient record page, the bill page, the printable
invoice sheet and the staff chart.

## Patient photos

`patients.photo` is optional. It takes a path on this site (`/images/patients/amelia.jpg`)
or a full `https://` URL, set when staff register a patient. The record page falls back to
a monogram tile built from the patient's initials when no photo is on file, and staff
photos of real patients should be treated as PHI — see the notes on real patient data
below. Three demo portraits ship in `public/images/patients/`; they are AI-generated
stand-ins for the seed data, not real people.

## Photography

12 images live in `public/images/`, all referenced by fixed paths, so you can drop in
your own files without touching code:

| File | Used on | Size |
|---|---|---|
| `hero.jpg` | homepage hero — hospital exterior + parking lot | 1200×900 |
| `care.jpg` | homepage "why families choose us" | 900×675 |
| `lobby.jpg` | homepage photo gallery (main reception) | 1100×619 |
| `emergency.jpg` | homepage gallery, stories, about | 1200×675 |
| `maternity.jpg` | homepage gallery, stories, about | 1200×1200 |
| `pediatrics.jpg` | homepage gallery, stories | 1200×900 |
| `imaging.jpg` | homepage gallery, about | 1200×675 |
| `pharmacy.jpg` | homepage gallery, patient info | 1000×1000 |
| `exterior.jpg` | patient info, about (wide crop of the hero shot) | 1400×788 |
| `story1-4.jpg` | story portraits (square) | 520×520 |

The hero and the patient-info/about shots are two crops of the same exterior photo, so the building stays consistent across pages. Placeholder imagery was generated for this demo; it shows no real patients or staff.
Replace it with licensed photos of your own team before launch.

## Staff console & patient records

Sign in at **`/admin`** — demo password `cedarridge` (run `npm run seed` first if you
want three sample patients with charts and invoices to click through) (set `ADMIN_PASSWORD` to change it).
The session is an HMAC-signed, HttpOnly, SameSite=Strict cookie that expires after
8 hours; wrong passwords are rate-limited to 6 tries per 15 minutes per IP.

What staff can do, all without JavaScript:

1. **Register a patient** — demographics, contact, insurance, allergies. The system
   issues a reference code such as `PT-4F7K-2M9Q` and shares it with the patient.
2. **File conditions** — name, ICD-10 code, status (active / monitoring / resolved),
   date noted, physician, clinical notes. Status can be changed inline later.
3. **File medical reports** — laboratory, imaging, pathology, cardiology, discharge
   summary or other; dated, attributed, with findings. Draft → final toggle.
4. **Raise an invoice** — up to four itemised charges (service, CPT-style code,
   quantity, unit price), optional insurance/charity adjustment and due date.
   Totals, payments and balance are computed from the line items (money is stored
   in integer cents, so nothing drifts).
5. **Post payments** — cash, card, bank transfer, check or insurance payout. The
   invoice moves through unpaid → partly paid → paid, or overdue past its due date.
6. **Print an invoice** — `/admin/patients/:ref/bills/:number` is a clean sheet with
   the hospital letterhead, the itemised bill and the bank details.

### Payment details per patient

The hospital-wide bank account and remittance address come from the environment
(`BANK_*` in `.env`) and live in `lib/billing.js`. Most patients use those, but some
don't: a study account bills to a research office, an employer or attorney lien pays
into a different account, a satellite clinic wants its own remit-to address.

So payment details are **per patient with a hospital-wide fallback**. On a patient's
chart, open **Payment details** and fill in only what differs — payee name, address
lines, city/state/ZIP, bank name, account holder, account and routing numbers, plus a
free-text note for the patient. Blank fields fall back to the hospital defaults; the
panel shows exactly what the patient will see before you save.

`POST /admin/patients/:ref/payment` saves, `POST /admin/patients/:ref/payment/clear`
goes back to the defaults. Routing numbers must be 9 digits, account numbers 4–34
characters, ZIP 5 digits (or ZIP+4), state a two-letter US code. The resolved details
appear on the public pay page, the branded invoice PDF and the statement PDF, and the
pay page warns the patient when their account differs from the standard details.

### The patient side

`/track` takes a reference code and shows the record summary: conditions, reports,
invoices and balances. Surname, phone, email and date of birth are **masked** on
these pages — the code is the only secret, so nothing else is handed out.

Each unpaid invoice links to `/pay/:ref/:invoice`, which shows the itemised bill and
a **bank transfer panel**: account name, account number, ABA routing number and the
exact amount, each with a one-click **Copy** button (plain selectable text without
JavaScript). The patient is told to quote `<reference code> <invoice number>` as the
payment reference — without it the transfer can't be matched. Card-by-phone,
in-person and check-by-mail options are listed alongside, and a patient who has
already sent money can log a **payment notice**, which appears on the staff
dashboard until a payment is posted against that invoice.

### Bank details and secrets

The account numbers in `lib/billing.js` are **placeholder/test values** and the pay
page says so in an on-screen notice. Before going live set:

| Env var | Purpose |
|---|---|
| `ADMIN_PASSWORD` | Staff console password (default `cedarridge`) |
| `ADMIN_SECRET` | HMAC key for session cookies (defaults to a hash of the password) |
| `BANK_ACCOUNT_NAME` / `BANK_NAME` / `BANK_ADDRESS` | Details shown on the pay page |
| `BANK_ACCOUNT_NUMBER` / `BANK_ROUTING_NUMBER` / `BANK_SWIFT` | Transfer details — setting the account number clears the "demo account" notice |

### Before you put real patient data in here

This is a working demo, **not** a compliant medical record system. The reference code
is the only thing protecting a record, and the JSON files are unencrypted on disk.
For real use you need, at minimum: real staff accounts with MFA and role-based access,
an audit log of every record view and edit, encryption at rest and in transit, backup
and retention policies, a signed BAA with your hosting provider, and a HIPAA security
risk assessment. The data layer is deliberately isolated behind `lib/patients.js`, so
it can be swapped for a real EHR/database without touching the templates.

## Database — Neon Postgres

The app has two interchangeable storage backends, chosen at boot by one environment
variable. Nothing in the routes or templates knows which is live.

| `DATABASE_URL` | Backend | Use |
|---|---|---|
| unset | JSON files in `./data` | demos, offline dev, `npm test` |
| set | Postgres / Neon | anything real |

### Connect a Neon database

1. Create a project at [neon.tech](https://neon.tech) — the free tier is plenty.
2. **Dashboard → Connection string**: copy it. It looks like
   `postgresql://neondb_owner:xxxx@ep-cool-name-12345.us-east-2.aws.neon.tech/neondb?sslmode=require`
   Use the **pooled** string (`...-pooler...`) if you'll deploy to a serverless host,
   the direct string for a normal long-running server.
3. Put it in `.env`:
   ```bash
   DATABASE_URL=postgresql://…@ep-…neon.tech/neondb?sslmode=require
   ```
4. Create the tables and load demo data:
   ```bash
   npm run db:init            # applies db/schema.sql (idempotent)
   npm run db:init -- --seed  # optional: three demo patients with charts + invoices
   ```
5. Start with the env file loaded:
   ```bash
   node --env-file=.env server.js
   ```
   The startup banner prints `Storage: Postgres via DATABASE_URL`, and the admin footer
   shows which store is live. `GET /api/health` returns `{"store":"postgres"}`.

SSL is required by Neon and is switched on automatically for any non-local host
(override with `PGSSL=disable|require`). DATE columns are returned as `YYYY-MM-DD`
strings so nothing shifts a day through a timezone.

### Schema

`db/schema.sql` is the whole data model — run it with `npm run db:init`:

| Table | Holds |
|---|---|
| `patients` | demographics, contact, insurance, allergies, optional photo, per-patient payment/remittance columns (`pay_*`), status |
| `conditions` | diagnosis, ICD-10, status, date noted, physician, notes |
| `reports` | laboratory / imaging / pathology reports, draft → final |
| `bills` | invoice header, unique `INV-2026-1001` number, due date |
| `bill_items` | itemised charges (`qty × unit_price_cents`) |
| `bill_adjustments` | insurance / charity / prompt-pay reductions |
| `payments` | money received, method, date, reference |
| `payment_notices` | "I've paid" claims from the pay page, pending staff verification |
| `appointments` | website booking requests (cookie-scoped) |
| `contact_messages` | website contact form |

Money is integer **cents** everywhere — no floats, no rounding drift. Invoice numbers
come from a Postgres sequence (`bill_number_seq`) so concurrent staff can't collide.
Patient reference codes are random (`PT-4F7K-2M9Q`) and inserted under a unique key,
retrying on the rare collision. The chart is assembled from normalised tables on read
(one query per table for a whole page of patients, so it stays cheap).

### Using a real database elsewhere

The backend interface lives in `lib/data/` — `pg.js` and `json.js` expose the same
functions (`listPatients`, `findPatient`, `createPatient`, `addBill`, `addPayment`,
`insertAppointment`, …). To support another engine, add a third file implementing that
interface and point `lib/data/index.js` at it; no route or template changes.

`test:pg` note: point `TEST_DATABASE_URL` at a **scratch** database — the suite truncates
every table before it runs.

```bash
TEST_DATABASE_URL="postgresql://…/neondb?sslmode=require" npm test     # 31/31
```

For real deployments, move from `schema.sql` + `db:init` to versioned migrations
(`node-pg-migrate`, `drizzle-kit`, `prisma migrate`), and keep `bill_number_seq`/enum
changes in those migrations.

## Troubleshooting

**`Failed running 'server.js'` with `Cannot find module 'express'` / `'pdfkit'`**
— `node_modules` is missing or older than `package.json`: run `npm install` in the
project folder, then restart. The PDF feature added `pdfkit` as a dependency, so an
existing checkout needs one `npm install` after updating.

If only `pdfkit` is missing, the site still boots: pages render normally, the console
prints `[pdf] pdfkit is not installed`, and the download links answer with a 503 page
that says the same thing, instead of the process dying.

**`node --test tests/` fails on Node 24** — the runner now treats a bare directory as a
module path. `npm test` is pinned to explicit files (`tests/api.test.js
tests/pg.test.js`), so use that.

**Nothing shows at `http://localhost:3000`** — check the port is free
(`PORT=3100 npm start`), and that `data/` is writable when running on the JSON store.

## Production notes

- `NODE_ENV=production` enables long-lived static caching and `Secure` cookies (serve over HTTPS).
- `PORT` and `HOST` env vars control binding (defaults `3000` / `0.0.0.0`); `HOSPITAL_TZ` sets the local date (default `America/Chicago`).
- The JSON store is a convenience default for demos. Point `DATABASE_URL` at Postgres (Neon) for anything with real traffic — the app switches backends on boot with no code changes.
- Appointments are *requests*: nothing is confirmed to the patient until staff call back.
  Wire an email/SMS provider (`nodemailer`, Twilio) into the `POST` handlers for that.
- All medical details, phone numbers (555 range), pricing and testimonials are placeholders.

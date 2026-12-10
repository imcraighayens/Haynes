# Ecoloans — LEDGER console + Quik1 app

One repo, one Supabase database, two finished front-ends:

| App | Who uses it | Served at | Source |
| --- | --- | --- | --- |
| **LEDGER** — the staff console: clients, loans, applications, logbook, petty cash, bank, settings | Ecoloans staff, desktop | `/ledger/` (`/` redirects here) | `ledger/index.html` |
| **Quik1** — the customer app: sign up, apply for a loan, see the decision, repay | Customers, phone (440×940) | `/quik1/` (`/app` redirects here) | `quik1/index.html` |

A customer submits a loan application in Quik1; it lands in the shared `applications` table;
LEDGER picks it up through its **Q1 connected apps** panel (Ledger tab), staff approve or
decline, and the verdict shows up in the customer's phone. Everything else staff do in LEDGER (loans, payments, petty
cash, bank, expenses, settings) is saved to the same database and comes back on the next load,
on any machine.

Hosting: Vercel (static files + `api/` functions, no build step). Database: Supabase project
`ledger-ecoloans` (project ref comes from `SUPABASE_URL`, not from this file). First-time setup is in [DEPLOY.md](DEPLOY.md); the
engineering contract is in [docs/BRIDGE-SPEC.md](docs/BRIDGE-SPEC.md).

## Rule zero: the apps are design-frozen

`ledger/index.html` and `quik1/index.html` (and the fonts, images, React and runtime files
beside them) are the two Claude Design bundles, unpacked verbatim. **Not one visual or
behavioural feature is changed.** The only two edits ever made inside those files:

1. LEDGER head: the runtime `<script>` is replaced by a boot shim (`ledger-sync.js`) that loads
   the same runtime after the cloud data is in place.
2. Quik1 head: one `<script src>` swapped from the demo-only link file to `quik1-link.js`.

Both apps already loaded their data layer dynamically; the bridge plugs into those seams. If a
change seems to need an edit to the app source inside `<x-dc>` / `text/x-dc`, it is the wrong
change. A readable copy of the original Quik1 logic sits in `quik1/original/` for reference
only (never loaded, never deployed). The Ledger copies were removed: they held client records.
The sample clients in `ledger/index.html` are made up. Never commit real client data.
Future Quik1 UI work starts from the Claude Design export in `design/claude-design/` (see `design/README.md`).

## Layout

```
ledger/                 LEDGER console (frozen) + 3 bridge modules
  index.html              design template + boot shim in <head>
  ledger-sync.js          boot pre-fetch, localStorage seeding, write mirror -> /api/ledger/sync
  ledjaa-db.js            LedjaaDB adapter the console imports; rows come from /api/ledger/state
  ledjaa-seed.js          SEED_LOANS = [] (no demo data, no "CSV lock")
quik1/                  Quik1 app (frozen) + 1 bridge module
  index.html              design template; script tag points at quik1-link.js
  quik1-link.js           window.Quik1Link backed by /api/quik1 (same API as the demo version)
api/                    Vercel Node functions, ESM, zero dependencies
  _lib/                   PostgREST client, auth, validation whitelists, rate limit, http helpers
  ledger.js              staff routes       (Bearer LEDGER_KEY)
  q1.js                  LEDGER's Q1 panel  (Bearer LEDGER_KEY)
  quik1.js               customer routes    (no auth; insert-only + read-own-by-id)
  ecoloans.js            marketing-site ingest (no auth; POST applications, source ecoloan_web)
supabase/migrations/    20261029_quik1_bridge.sql — additive only
tests/  tools/  docs/   unit + boot tests, boot-test runner, the spec (not deployed)
vercel.json             redirects, security headers, cache rules
```

## How the bridge works

### Boot sequence

```
  LEDGER (/ledger/)                                  Quik1 (/quik1/)
  ─────────────────                                  ───────────────
  index.html <head>                                  index.html <head>
     │                                                  │
     ▼                                                  ▼
  ledger-sync.js (classic script)                    quik1-link.js (classic script)
     │ read localStorage['ledjaa.supabase']            │ defines window.Quik1Link synchronously
     │ {url:/api/ledger, key:LEDGER_KEY}               │ loads own records from localStorage
     │                                                  │ ['quik1-link-v1'], flushes outbox
     ├─ key set? ──GET /api/ledger/state──► api ──► Supabase
     │              (≤ 8 s, else local-only)            │
     │ seed localStorage: logbook, petty, bank,         ▼
     │ expenses, org, q1.apps (Quik1 entry)           dc runtime compiles the template,
     ▼                                                mounts React, app calls
  inject dc runtime <script> ─► compiles template,    Quik1Link.subscribe()/submit*()
     mounts React, app constructor reads the
     seeded localStorage synchronously
     │
     ▼
  app.initDb() → import('./ledjaa-db.js')
     │  (top-level await: db.ready = the same /state response)
     ▼
  db.toConsoleState() → {clients, loans, employees} → setState(dbReady:true)
     │
     ▼
  every later save: db.insert/update/softDelete + localStorage writes
     └─ debounced ──POST /api/ledger/sync──► api ──► Supabase (upsert / soft-delete only)
```

### Application flow

```
  phone                 Vercel API                 Supabase              LEDGER (admin browser)
  ─────                 ──────────                 ────────              ──────────────────────
  Quik1 "Apply"
    │ Quik1Link.submitApplication()
    │ id = 'ap_' + 12 hex (client-side, used as linkId at once)
    ├──POST /api/quik1/applications──► validate, rate-limit
    │                                  insert applications
    │                                  {source:'quik1', status:'new'} ──► row
    │◄── {id, status:'Needs decision'}
    │
    │  (every 6 s while undecided)                                      Q1 connected apps panel
    │                                                                   polls every minute:
    │                                   applications ◄──select──────── GET /api/q1/applications?status=new
    │                                   where source='quik1'            (Bearer LEDGER_KEY)
    │                                                                        │ qkMap → console rows
    │                                                                        ▼
    │                                                                   staff: Approve / Decline
    │                                   update status, decided_at,  ◄── PATCH /api/q1/applications/:id
    │                                   decision{verdict,amount,at}      {status:'approved'|'declined'}
    │
    ├──GET /api/quik1/applications/:id──► select by id ──────────────► {id, status:'Approved', decision}
    │◄── decision {verdict, amount, by, note, at}
    ▼
  Quik1 shows the verdict (same state shape the app always read); polling stops
```

Sign-ups (`POST /api/quik1/signups`) and service requests (`POST /api/quik1/requests`) follow the
same POST-then-poll pattern into `q1_signups` / `q1_requests`; repayment confirmations are read
from `q1_repayments` under the customer's own key (`app:<applicationId>`).

### EcoLoans marketing site

`https://ecoloan.co.za` (and the `ecoloans.co.za` spelling, with or without `www`) can submit a
loan application straight into the same `applications` table. The route is public: no
`LEDGER_KEY`. It has its own hourly, per-phone and per-IP caps, and its own CORS allowlist.

```
POST https://<project>.vercel.app/api/ecoloans/applications
Content-Type: application/json
```

```json
{
  "name": "Thandi Mokoena",
  "phone": "082 123 4567",
  "email": "thandi@example.co.za",
  "amount": 10000,
  "term": 3,
  "purpose": "School fees",
  "takeHome": "R10 000 to R20 000",
  "employer": "Sibanye",
  "bank": "Capitec",
  "province": "North West",
  "loanType": "personal",
  "submittedAt": "2026-11-05T08:00:00.000Z",
  "docs": ["South African ID", "Latest 3 payslips"]
}
```

`201` `{ "id": "ew_…", "ref": "EW-…", "status": "new" }`. A retry that sends the same well-formed
`ew_` + 12 hex id gets `200` with the stored `id`, `ref` and `status`.

Required: `name`, `phone`, and `amount` (1–50000). The live form's `aName`, `aCell`, and `aAmt`
are accepted as those fields. A missing amount is `400` `amount is required`.
Income is optional. Send a number in `income` or `net_income` when you have one. A pay band
such as `takeHome` / `aTake` (`R5 000 to R10 000`) is stored on `meta.takeHome`, and `net_income`
defaults to `0`.
Other optional fields: `aEmail`, `aterm` / `term_months`, `why` / `awhy`, `employer` / `employment`
/ `aEmp`, `bank` / `aBank`, `province` / `aProv`, `loanType` / `type` / `atype` (`personal` or
`business`, stored on `meta.raw`), `idNumber`, `docs` (names only, up to 5).

The row is `source: "ecoloan_web"`, `status: "new"`. Nothing on this route approves it.
Staff see the row on `GET /api/ledger/state` (newest 500 applications, every source). The Q1
connected-apps panel lists `source: "quik1"`.

Browsers on these exact origins pass CORS (preflight `OPTIONS` and the `POST`):

- `https://ecoloan.co.za`
- `https://www.ecoloan.co.za`
- `https://ecoloans.co.za`
- `https://www.ecoloans.co.za`

```js
await fetch('https://<project>.vercel.app/api/ecoloans/applications', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name, phone, amount, term, purpose, loanType })
});
```

## Where data lives

| Data | Table | Written by |
| --- | --- | --- |
| Staff accounts | `employees` | LEDGER (via `ledjaa-db.js`) |
| Clients, loans | `clients`, `loans` | LEDGER (upsert; `deleted_at` instead of delete) |
| Loan applications (walk-in and Quik1) | `applications` (+ `meta`, `decision` from the migration) | Quik1 inserts; LEDGER decides |
| Logbook | `audit_log` (append-only) | LEDGER mirror (insert only) |
| Petty cash, bank transactions, expenses | `petty_cash`, `bank_tx`, `expenses` | LEDGER mirror |
| Org name, bank opening balance, contract text | `settings` (single row `org`) | LEDGER mirror (fee/NCR columns stripped) |
| Full-state backup from Settings → Supabase | `ledger_book` | LEDGER's own "Supabase book" feature, pointed at `/api/ledger` |
| Customer sign-ups, requests, repayment flags | `q1_signups`, `q1_requests`, `q1_repayments` | Quik1 / bridge |

Browsers keep a cache (`localStorage`) so both apps open instantly and work offline; the cloud
copy is the source of truth and wins on the next load.

## Security model

* **Service role key is server-only.** Only the Vercel functions hold `SUPABASE_SERVICE_ROLE_KEY`;
  it never appears in either app, in git, or in a response. Supabase RLS stays as it was: no
  `anon` access to any table, staff-only policies on the new tables.
* **`LEDGER_KEY` lives in the admin's browser.** Staff paste it once under Settings → Supabase
  (`localStorage['ledjaa.supabase'].key`). Every `/api/ledger/*` and `/api/q1/*` call sends it
  as `Authorization: Bearer …`; the server compares it in constant time. Rotate it by changing
  the Vercel env var and pasting the new value in Settings.
* **Quik1 borrowers sign in with a PIN they choose.** Staff create a single-use invite
  from a client row (`POST /api/ledger/quik1-invites`). The client opens the link, enters a
  PIN of `QUIK1_PIN_LENGTH` digits twice (`shared/pin-length.js`), and the server stores only a salted scrypt hash. Weak patterns
  (one repeated digit, or a straight run) are refused. Returning visits
  on a recognised device send the account reference plus that PIN. A new device needs
  a single-use email link when `QUIK1_EMAIL_FROM`, `QUIK1_EMAIL_API_URL`, and
  `QUIK1_EMAIL_API_KEY` are set, and never on a production host. Leave them unset:
  no link is issued, and the phone says "This phone isn't linked yet. Please contact
  EcoLoans and we'll reset your access." Five failed PIN attempts lock
  the account for 15 minutes (`QUIK1_LOCKOUT_MINUTES`); a new staff invite clears the
  lock immediately. A PIN stored at an older length does not sign in. Staff set a new login PIN, or the client opens a new invite.
  Borrower book routes, including `GET /api/quik1/me` and available credit, answer 401
  with no session. A signed-in borrower can submit an SA ID (`POST /api/quik1/identity`).
  It is stored as AES-256-GCM ciphertext under `QUIK1_ID_KEY` and the client receives
  only the last four digits. After that post succeeds, the phone's local signup keeps
  those four digits and drops the rest. Public signup still ignores an ID number.
  `QUIK1_BORROWER_PIN=1` is the live switch on every host, next to `QUIK1_SESSION_SECRET`
  (32+ characters). Leave either unset and redeem and sign-in answer 503. On production,
  `QUIK1_ID_KEY` and `QUIK1_ID_HMAC_KEY` must also be non-empty. A preview needs only the
  flag and the session secret.
* **Public application routes are insert-only.** `/api/quik1/applications`, signups, requests,
  and repayments have no auth, are rate-limited per IP,
  caps bodies at 16 KB, whitelists every field, and can only insert a new row or
  read one row by its unguessable id. It cannot list, update or delete anything.
  `/api/ecoloans/applications` is the same idea for the marketing site: its own per-IP bucket
  (`ECOLOANS_RATE_LIMIT`, default 30/min), its own database caps (`ECOLOANS_HOURLY_CAP` 60/hour,
  `ECOLOANS_PHONE_DAILY_CAP` 3/phone/day, counted on `source = ecoloan_web`), and a four-origin
  CORS allowlist. `ALLOWED_ORIGIN` still applies only to Quik1 and staff routes.
* **The server never deletes.** Rows are retired with `deleted_at`; `audit_log` is never
  updated; the Postgres triggers that enforce this stay in place.
* Responses are `Cache-Control: no-store`; nothing logs names, ID numbers or bank details.
* Site-wide headers (`vercel.json`): `nosniff`, `Referrer-Policy`, `Permissions-Policy`
  (camera/mic/geolocation off — neither app uses them) and `frame-ancestors 'self'`, which
  stops other sites framing the apps while leaving LEDGER's own YouTube embed untouched.

## What waits for a person

**Quik1 sign-ups** are stored as `Pending review`. The app already shows that screen, and it
stays there until someone decides. Public `/api/quik1` routes do not store an SA ID number.
**Loan applications** are stored as `new` (`Needs decision`) and wait for a staff decision.

## What is not touched

* NCR registration, company registration, fee logic (`default_collection_fee`, `protection_fee`),
  contract clauses: the server strips these columns from every write and the migration never
  references them.
* Existing tables, policies, triggers, `is_staff()` / `is_admin()`: the migration is additive
  (two nullable/defaulted columns on `applications`, four new tables, idempotent indexes).
* The two apps' design and behaviour (rule zero).

## Run it on your laptop (port 5410)

```bash
npm run dev
```

Opens Quik1 at `http://localhost:5410/quik1/` and Admin at `http://localhost:5410/ledger/`
(key `testkey`) on the fake database in `tests/fixtures/state.json`. No `.env`, nothing leaves
the machine.

```bash
npm run dev:live
```

Same addresses, but against the real Supabase project in `.env` (`SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`, `LEDGER_KEY`). Guards in `tools/dev-live.js`, each tested in
`tests/dev-live.test.js`:

| Default in live mode | To change it (`npm run dev:live -- <flag>`) |
| --- | --- |
| **Read-only.** Database writes are blocked locally; staff sign-in still works. A blocked Quik1 submission gets a 403, so the phone's outbox drops it rather than sending it later. | `--allow-writes`. Anything saved is a real row and is never hard-deleted. |
| Production project (`rcektqecduuzqqmcsgat`) refused. | `--prod` |
| "Reset demo data" off, whatever `.env` says. | None. It is never available against a real project. |
| Twilio keys dropped (call/SMS show "Not configured"). | `--allow-twilio` |
| `Q1_WEBHOOK_URL` dropped. | `--allow-webhook` |
| `/__mock/*` inspection endpoints removed; the real `LEDGER_KEY` is never printed. | None. |

The server listens on `127.0.0.1` only. Staff sign-in sets a `Secure` cookie, which Chrome and
Firefox accept on `localhost`; use one of those for Admin.

## Local testing

```
npm test            # unit tests, node:test, fetch mocked — no network
npm run boot:ledger # headless boot of /ledger → /tmp/ledger.png (Playwright, preinstalled globally)
npm run boot:quik1  # headless boot of /quik1  → /tmp/quik1.png
```

For the apps on port 5410 without Vercel, see "Run it on your laptop" above.
Full stack through Vercel instead: copy `.env.example` to `.env`, fill it in, run `vercel dev`, open
`http://localhost:3000/ledger/`, paste `LEDGER_KEY` under Settings → Supabase → Connect, then
submit a test application from `http://localhost:3000/quik1/`. Details in
[tests/README.md](tests/README.md).

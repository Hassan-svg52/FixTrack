# FixTrack

**Smart garage management and real-time vehicle service tracking.** Customers book a slot, follow their car through each repair stage live, and approve itemised estimates before any work begins. Mechanics work from a priority queue with digital inspections, notes, photos and part usage. The workshop admin handles intake, assignment, inventory, invoicing and analytics.

TypeScript end to end · React 19 + Vite · Node/Express 5 · MongoDB (transactions) · Redis · Socket.io

---

## Contents

1. [Quick start](#quick-start)
2. [Demo accounts](#demo-accounts)
3. [Project layout](#project-layout)
4. [Architecture](#architecture)
5. [Configuration](#configuration)
6. [Scripts](#scripts)
7. [API reference](#api-reference)
8. [Real-time events](#real-time-events)
9. [Testing](#testing)
10. [Deployment](#deployment)
11. [Requirements coverage](#requirements-coverage)

---

## Quick start

Requires **Node.js ≥ 18.18** (developed on Node 25).

### Easiest: double-click `start.bat` (Windows) or run `npm run app`

Installs dependencies on the first run, starts the API and the web app, and opens <http://localhost:5173>. No MongoDB or Docker install is needed. Data is saved in the `.data/` folder, so it survives restarts; delete that folder to start again from the demo data. Close the window (or press Ctrl+C) to stop.

Redis: on Windows, `npm run app` also starts the portable Redis in `.tools/redis/` (Redis 5.0.14.1 from [tporadowski/redis](https://github.com/tporadowski/redis/releases/tag/v5.0.14.1), on 127.0.0.1:6379, data in `.data/redis`) and `server/.env` points at it with `REDIS_URL=redis://127.0.0.1:6379`. If a Redis is already running on 6379 it uses that one; if neither is there, the API falls back to its in-process stand-in. `.tools/` is not committed: on another PC, unzip `Redis-x64-5.0.14.1.zip` into `.tools/redis/`.

> **Windows + Node 24.15:** that Node release can crash on Windows when many connections open quickly (exit code `0xC0000409`, `UV_HANDLE_CLOSING` assertion). Node 24.24 and 22.24 did not show it in testing; update Node if you see it. `start.bat` uses the Node in `.tools/node/` when it is there (the official `node-v24.24.0-win-x64.zip`, unzipped), and `npm run app` restarts the API or the web server if one of them crashes.

### Option A: no database install (fastest)

```bash
npm install
npm run dev:memory
```

This starts an in-memory MongoDB **replica set** (so transactions are real), uses an in-process Redis mock, seeds the demo workshop and runs both apps:

- Web: <http://localhost:5173>
- API: <http://localhost:5000/api/health>

Data is discarded when you stop it.

### Option B: persistent local stack (Docker)

```bash
npm install
cp server/.env.example server/.env      # then set JWT_SECRET (see below)
cp client/.env.example client/.env
npm run services:up                     # MongoDB 7 (replica set rs0) + Redis 7
npm run seed                            # idempotent; `npm run seed -- --reset` to start over
npm run dev                             # API :5000 + web :5173 with hot reload
```

To generate a `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

> **MongoDB must be a replica set.** Booking capacity, stock deduction, status changes and invoice creation use multi-document transactions. The Docker compose file and MongoDB Atlas both provide one. A standalone `mongod` still works, but the server logs a warning and falls back to compensating writes.

---

## Demo accounts

Every account uses the password **`FixTrack@2026`** (`SEED_PASSWORD`). In development the login page also has one-click buttons for these.

| Role     | Email                                                           | What to try |
|----------|-----------------------------------------------------------------|-------------|
| Admin    | `admin@fixtrack.dev`                                            | Dashboard, **New job card** (plate `FTX-4821`, or a new plate for a walk-in), Appointments → Confirm / Check in, Inventory → Update stock |
| Mechanic | `imran@fixtrack.dev` · `waqas@fixtrack.dev` · `kamran@fixtrack.dev` | Queue → open a job → DVI, notes, photos, **Confirm used** on parts, move to Quality Check |
| Customer | `customer@fixtrack.dev`                                         | Open the job in *Estimate Sent* → **Approve**, Book a service, download an invoice PDF |

The seed creates one job at every stage, 8 closed and invoiced jobs, low-stock parts (`ENG-TBK-01` is out of stock) and pending appointments.

To see live tracking, open the same job as admin in one browser and as the customer in another (or a private window), then act in either one.

---

## Project layout

```
FixTrack/
├── package.json            npm workspaces + root scripts
├── docker-compose.yml      MongoDB (rs0) + Redis for local dev
├── server/                 Express API (ESM, TypeScript strict)
│   ├── src/
│   │   ├── config/         env (Zod-validated), logger (pino), db, redis
│   │   ├── models/         Mongoose schemas: all carry shopId + indexes
│   │   ├── validators/     Zod request schemas
│   │   ├── middleware/     auth, rate limit, sanitize, upload, errors
│   │   ├── services/       business logic (transactions, cache, notifications)
│   │   ├── controllers/    thin HTTP adapters
│   │   ├── routes/         /api/* routers
│   │   ├── sockets/        Socket.io auth, rooms, emitters
│   │   ├── jobs/           appointment → job-card scheduler
│   │   ├── scripts/        seed, dev:memory
│   │   └── utils/          AppError, state machine constants, money, dates
│   └── tests/              unit/ (Vitest) · integration/ (Supertest on an in-memory replica set)
└── client/                 React SPA (Vite, Tailwind 4, TanStack Query)
    └── src/
        ├── components/     ui/ primitives · layout/ · job/ panels · charts/
        ├── context/        Auth, Toast, Socket providers
        ├── pages/          public/ · customer/ · mechanic/ · admin/ · shared/
        ├── hooks/ lib/     api client, types, formatters, form state
        └── App.tsx         role-guarded, route-split routing
    └── tests/              Vitest + React Testing Library
e2e/                        Playwright specs + fixtures (isolated stack)
postman/                    Postman collection + environments (generated)
docs/api/openapi.json       OpenAPI 3.1 spec (generated from the routers)
docs/testing/TESTING.md     test strategy, results, coverage, evidence checklist
.github/workflows/ci.yml    lint → typecheck → tests + coverage → API → E2E → deploy
```

---

## Architecture

```
 React SPA ──HTTPS /api──▶ Express ──▶ services ──▶ MongoDB (replica set)
     ▲                        │            │
     │                        │            └──▶ Redis: cache, rate limit, token denylist
     └──── Socket.io ◀────────┘ (job:updated, notification:new, …)
```

**Request path.** Each request passes through these layers in order:

`helmet` → `cors` → `compression` → JSON body (1 MB) → operator sanitiser → request id → rate limit → `authenticate` → `authorize(role)` → Zod validation → controller → service.

Errors always come back as:

```json
{ "error": { "message": "…", "code": "…", "fields": { "path": "message" }, "requestId": "…" } }
```

Validation errors return **422**, with `fields` keyed by input path. The UI maps them onto the matching form inputs.

**Job state machine.** `received → diagnosed → estimate_sent → approved → in_repair → quality_check → ready_for_pickup → closed`, with `cancelled` allowed before repair. `transitionJob` checks four things:

- the move is legal from the current status;
- the actor's role may make it;
- the system-only steps (`estimate_sent` and `approved` happen only when an estimate is sent or decided);
- preconditions: estimate approved, mechanic assigned, no add-on awaiting approval, all parts confirmed.

The update is conditional on the current status, so two concurrent clicks cannot both succeed. It writes an immutable `StatusLog` in the **same transaction**. Closing a job creates its invoice in that transaction too, deducting any deposit.

**Concurrency guarantees** (all covered by tests):

- **Booking capacity:** a `SlotCounter` conditional upsert plus a unique index. Five concurrent requests for a 2-car slot give exactly 2 bookings and 3 × 409 responses.
- **Stock:** deducted with a conditional `$inc` (`stockQty ≥ qty`) inside a transaction, so stock never goes negative.
- **Appointment conversion:** an appointment converts to a job card at most once (partial unique index).

**Redis.** Used for:

- cache-aside for analytics, inventory and low-stock, categories, shop settings, plate lookups and vehicle history;
- invalidation by namespace version bump (`INCR nsv:<ns>`), which needs no `KEYS` scans;
- fixed-window rate limits;
- a JWT `jti` denylist for logout.

If Redis is unreachable, the API keeps working: the cache is bypassed and rate limiting and the denylist fall back to in-process memory. `/api/health` reports the degraded state.

**Auth.**

- bcrypt with ≥ 10 rounds (12 by default).
- Short-lived JWTs carry `jti`, issuer, audience and a `tokenVersion`. Logout revokes the `jti`. Password change, password reset and staff deactivation bump `tokenVersion`, which signs out every other device.
- Reset tokens are random, stored only as SHA-256 hashes, and single-use with a TTL.
- Customers can only see their own vehicles, jobs and invoices. Internal notes, draft estimates and cost prices never reach them.

**Notifications.** `notify()` persists an in-app notification, pushes it over Socket.io and then sends email (Nodemailer) and optional SMS (Twilio) in the background. Delivery status is recorded on the notification. Without SMTP configured, emails are rendered to the log instead of sent.

**Frontend.**

- Server state lives in TanStack Query. Socket events only *invalidate* queries, so every screen re-reads authoritative data from the API.
- Each portal is lazy-loaded.
- Tables become labelled cards below 768 px. Every route was checked for zero horizontal overflow at **360 px**.
- Every mutation shows a loading state and inline field errors.
- Charts are single-series, include a hover/keyboard tooltip and a table view, and keep their frame (dimmed) while refetching.

**Time zone.** Booking dates, "today" counters and analytics buckets use the **server process time zone**. Set `TZ` (for example `TZ=Europe/London`) to the workshop's zone on hosts that default to UTC.

---

## Configuration

All configuration is read from environment variables and validated at boot. An invalid value stops the server with a readable list of problems. Secrets are never committed (`.env` is git-ignored). See [`server/.env.example`](server/.env.example) for every variable with comments.

| Variable | Required | Default | Notes |
|---|---|---|---|
| `JWT_SECRET` | **yes** | — | ≥ 32 characters |
| `MONGODB_URI` | **yes** in prod | `mongodb://localhost:27017/fixtrack` | Use a replica set / Atlas URI |
| `REDIS_URL` | no | *(empty → no Redis)* | `redis://`, `rediss://` (Upstash), or `memory://` for dev/test |
| `CLIENT_URL` | prod | `http://localhost:5173` | CORS origin and links in emails |
| `CORS_ORIGINS` | no | — | Extra comma-separated origins |
| `API_URL` | prod | `http://localhost:5000` | Absolute links for local uploads |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | no | — | Empty host → emails are logged |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM_NUMBER` | no | — | Enables SMS |
| `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` | no | — | Online card payments. Use test keys (`sk_test_…` / `pk_test_…`). See *Online payments* below |
| `STRIPE_WEBHOOK_SECRET` | no | — | Verifies `POST /api/payments/stripe/webhook` |
| `PAYMENTS_DEMO_MODE` | no | on outside production when Stripe is not set | Simulated checkout for demos before Stripe is connected |
| `CLOUDINARY_URL` | no | — | Photo storage; otherwise `server/uploads/` |
| `BCRYPT_SALT_ROUNDS` | no | `12` | 10–15 |
| `RATE_LIMIT_*` | no | auth 10 / 15 min, API 600 / min | |
| `APPOINTMENT_CONVERSION_INTERVAL_SECONDS` | no | `300` | Auto check-in of confirmed bookings |
| `TZ` | recommended | host zone | See *Time zone* above |

Client (`client/.env`):

- `VITE_API_URL`: the API origin in production. Leave it empty in development, where the Vite proxy forwards `/api`, `/uploads` and `/socket.io` to `VITE_DEV_PROXY_TARGET`.

### Online payments (Stripe)

Customers pay an invoice from **Invoices → Pay now** (or the *Balance due* card on their overview): they pick the full balance or a part payment, then pay by card. The checkout runs in one of three modes, reported by `GET /api/payments/config`:

| Mode | When | What the customer sees |
|---|---|---|
| `stripe` | Both Stripe keys are set | Stripe's Payment Element (card, 3-D Secure). With test keys, the page lists Stripe's test cards |
| `demo` | No keys, not production (or `PAYMENTS_DEMO_MODE=true`) | The same flow without a card form; *Pay* simulates a successful card payment. Nothing is charged |
| `disabled` | Production without keys | "Pay at the workshop counter" |

To connect Stripe in test mode:

1. Copy the test keys from <https://dashboard.stripe.com/test/apikeys> into `server/.env` as `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY`, and restart the API.
2. For webhooks in development, run `stripe listen --forward-to localhost:5055/api/payments/stripe/webhook` and put the `whsec_…` it prints in `STRIPE_WEBHOOK_SECRET`. In production, add the endpoint in the Stripe dashboard with the `payment_intent.succeeded` event.
3. Pay with `4242 4242 4242 4242`, any future expiry and any CVC.

The invoice is only marked paid after the server confirms with Stripe that the PaymentIntent succeeded, either from the webhook or by retrieving the intent when the browser reports back. Each intent is applied once, so both arriving is safe. If a card payment arrives for an invoice that was settled at the counter in the meantime, it is not applied and the admins are notified to refund it.

---

## Scripts

Run these from the repository root.

| Command | What it does |
|---|---|
| `npm run dev` | API (tsx watch) + web (Vite) against your `.env` services |
| `npm run dev:memory` | Same, but with in-memory MongoDB replica set + Redis mock, auto-seeded |
| `npm run seed` | Idempotent demo data (`-- --reset` wipes and re-seeds the demo shop) |
| `npm run services:up` / `services:down` | Start or stop MongoDB + Redis in Docker |
| `npm run typecheck` | `tsc` for server and client (strict) |
| `npm run lint` | ESLint for both workspaces |
| `npm test` | Server (372) and client (87) Vitest suites |
| `npm run test:unit` / `test:integration` | Unit tests only / API integration tests only |
| `npm run test:coverage` | Both suites with coverage and enforced thresholds |
| `npm run test:api` | Postman collection via Newman against an isolated API on :5099 |
| `npm run test:e2e` | Playwright end-to-end tests (starts its own API and web app) |
| `npm run api:sandbox` | Disposable seeded API on :5099 for the Postman app |
| `npm run openapi -w server` / `postman:build` | Regenerate the OpenAPI spec / Postman files |
| `npm run build` | Compile the API to `server/dist`, build the SPA to `client/dist` |
| `npm start` | Run the compiled API |
| `npm run verify` | typecheck → lint → test → build (what CI should run) |

---

## API reference

- Base path: `/api`. Requests and responses are JSON.
- Authenticate with `Authorization: Bearer <token>`.
- Lists return `{ items, total, page, limit }` and accept `?page=&limit=`.
- Roles: **C** customer · **M** mechanic · **A** admin.

### Auth & profile

| Method & path | Roles | Purpose |
|---|---|---|
| `POST /auth/register` | public | Customer sign-up → session |
| `POST /auth/login` | public | → `{ token, expiresAt, user }` (rate-limited per IP + email) |
| `POST /auth/logout` | any | Revokes the current token |
| `POST /auth/forgot-password` · `POST /auth/reset-password` | public | Emailed single-use reset link |
| `POST /auth/change-password` | any | Returns a fresh session; signs out other devices |
| `GET /auth/me` · `PATCH /auth/me` | any | Current user / update name, phone, address |

### Shop, people & search

| Method & path | Roles | Purpose |
|---|---|---|
| `GET /public/shop` | public | Name, hours, slots, bookable services (no personal data) |
| `GET /shop/settings` · `PATCH /shop/settings` | A | Profile, currency, tax, capacity, slots, working days |
| `GET /service-categories` · `POST` · `PATCH /:id` | A (read: any) | Service catalogue |
| `GET /users/mechanics` · `POST` · `PATCH /:id` | A | Staff with live workload; deactivation revokes sessions |
| `GET /users/customers` · `GET /:id` · `POST` | A, M (create: A) | Search by name, email, phone or plate; walk-in creation |
| `GET /search?q=` | A, M | Front-desk search across customers and vehicles |

### Vehicles & appointments

| Method & path | Roles | Purpose |
|---|---|---|
| `GET /vehicles` · `POST` · `GET/PATCH/DELETE /:id` | C (own), A | Garage; plate unique per shop; delete = archive |
| `GET /vehicles/:id/history` | C (own), A | Full service history (cached) |
| `GET /vehicles/lookup/:plate` | A, M | Intake lookup with owner, history and open job |
| `GET /appointments/availability?date=` | any | Remaining capacity per slot |
| `GET /appointments` · `POST` | C (own), A / C | List / book (capacity-checked) |
| `PATCH /appointments/:id/confirm` · `/reschedule` · `/reject` · `/cancel` | A (cancel: C) | Decisions notify the customer |
| `POST /appointments/:id/convert` | A | Check in → job card (also automatic on the day) |

### Jobs & estimates

| Method & path | Roles | Purpose |
|---|---|---|
| `GET /jobs` | all (scoped) | `scope=open\|closed\|all`, `status`, `mechanicId`, `search`, date range |
| `POST /jobs` | A | Intake: vehicle, issues, odometer, priority, mechanics, deposit |
| `GET /jobs/:id` | all (scoped) | Job, status log, estimates, invoice, feedback, `allowedTransitions` |
| `PATCH /jobs/:id` | A | Issues, priority, promised time, odometer, deposit |
| `POST /jobs/:id/transition` `{to, note}` | M, A | State machine (see above) |
| `PUT /jobs/:id/mechanics` | A | Assign / reassign (notifies) |
| `PUT /jobs/:id/dvi` | M, A | Digital vehicle inspection checklist |
| `POST /jobs/:id/notes` | M, A | Internal or customer-visible notes |
| `POST /jobs/:id/photos` (multipart) · `DELETE /jobs/:id/photos/:photoId` | M, A | ≤ 6 images, magic-byte checked |
| `GET /jobs/:id/estimates` · `POST` | all (scoped) / M, A | List (customers never see drafts) / draft primary or add-on estimate |
| `PUT /estimates/:id` · `DELETE /estimates/:id` | M, A | Edit (revisioned) / delete draft |
| `POST /estimates/:id/send` | M, A | Sends to customer → `estimate_sent` |
| `POST /estimates/:id/decision` `{decision, note}` | C (own), A | Approve / reject → `approved` |
| `POST /estimates/:id/lines/:lineId/use` | M, A | Confirms a part was fitted → transactional stock deduction |

### Inventory, invoices, notifications, analytics

| Method & path | Roles | Purpose |
|---|---|---|
| `GET /inventory` · `GET /inventory/:id` | M, A | Catalogue + stock ledger (cost price admin-only) |
| `POST /inventory` · `PATCH /inventory/:id` | A | Create / edit / deactivate parts |
| `POST /inventory/:id/stock` `{type, qty, note}` | A | Restock or correction (ledgered) |
| `POST /inventory/:id/reorder-requests` | M, A | Flags a shortage to admins |
| `GET /inventory/low-stock` · `GET /inventory/reports/top-used` | M, A / A | Alerts and usage report |
| `GET /invoices` · `GET /invoices/:id` | C (own), A | Filter by `paymentStatus`; includes outstanding total |
| `GET /invoices/:id/pdf` | C (own), A | PDF download |
| `POST /invoices/:id/payments` | A | Partial or full payments taken at the counter |
| `GET /payments/config` | any | Checkout mode: `stripe`, `demo` or `disabled` |
| `POST /invoices/:id/checkout` `{amount?}` | C (own) | Starts an online payment; in Stripe mode returns the PaymentIntent client secret |
| `POST /invoices/:id/checkout/confirm` `{paymentIntentId}` | C (own) | Server checks the intent with Stripe and applies it once |
| `POST /invoices/:id/checkout/demo` `{amount?}` | C (own) | Simulated card payment (demo mode only) |
| `POST /payments/stripe/webhook` | Stripe | Signature-verified; applies `payment_intent.succeeded` |
| `GET /notifications?unread=true` · `POST /notifications/read` | any | In-app inbox |
| `GET /analytics/dashboard` | A | Revenue series, pipeline, top services and parts, turnaround, ratings, low stock, workload |
| `GET /analytics/revenue` · `status` · `services` · `turnaround` · `mechanics` · `feedback` | A | Individual reports (`from`, `to`, `granularity`) |
| `GET /feedback` · `POST /feedback` | A, C / C | One rating per closed job |
| `GET /api/health` | public | Mongo / Redis status, uptime |

---

## Real-time events

The client connects with `io(API, { auth: { token } })` and the server verifies the JWT during the handshake. Each user joins `user:<id>`. Staff also join `staff:<shop>`, and admins join `admins:<shop>`. A client can emit `job:subscribe` (ownership-checked) to follow a single job.

| Event | Sent to | Payload | Effect in the UI |
|---|---|---|---|
| `job:updated` | job room, owner, staff | `{ _id, status, roNumber, … }` | Stepper, boards and dashboards refetch |
| `notification:new` | user | notification | Bell count + toast |
| `inventory:low` | admins | part summary | Low-stock banners refresh |
| `appointment:updated` | customer, admins | appointment | Booking lists refresh |
| `invoice:updated` | customer, admins | `{ invoiceId, paymentStatus, balance }` | Invoice pages, balances and badges refresh |

In the end-to-end browser check, a customer approving an estimate moved the admin's open job screen to *Approved* in about 230 ms, with no reload.

---

## Testing

Full guide, results and coverage notes: **[docs/testing/TESTING.md](docs/testing/TESTING.md)**.

```bash
npm test                 # 502 Vitest tests (server unit + integration, client unit + component)
npm run test:coverage    # same, with coverage thresholds
npm run test:api         # Postman collection (85 requests, 314 assertions) via Newman
npm run test:redis       # the Redis cache, rate limit and logout checks against the real Redis (app running)
npm run test:e2e         # Playwright, 23 tests across customer, mechanic and admin
```

Nothing touches your data:

- server tests use an in-memory MongoDB **replica set** (real transactions) and the Redis mock;
- the Postman and Playwright runs start their own throwaway API.

**API docs:**

- Swagger UI: `http://localhost:5055/api/docs`
- Spec: `/api/openapi.json`, committed at `docs/api/openapi.json`. Turn both off with `API_DOCS_ENABLED=false`.
- Postman: `postman/FixTrack.postman_collection.json`, with `local` and `sandbox` environments.

**CI:** `.github/workflows/ci.yml` runs lint, typecheck, build, unit and integration tests with coverage, API and E2E tests on every push and PR. It deploys `main` only when all of them pass.

---

## Deployment

The reference setup is **MongoDB Atlas + Upstash Redis + Render (API) + Vercel (web)**. Any Node host and static host will work.

1. **MongoDB Atlas.** Create an M0+ cluster (always a replica set). Add a database user and network access, then copy the `mongodb+srv://…/fixtrack` URI.
2. **Redis (optional, recommended).** Upstash or Redis Cloud. Use the `rediss://` URL.
3. **API on Render:** a *Web Service* from this repo.
   - Build command: `npm ci && npm run build -w server`
   - Start command: `npm run start -w server`
   - Health check path: `/api/health`
   - Environment: `NODE_ENV=production`, `JWT_SECRET`, `MONGODB_URI`, `REDIS_URL`, `CLIENT_URL=https://<your-vercel-app>`, `API_URL=https://<your-render-api>`, `TZ=<workshop zone>`, plus SMTP and `CLOUDINARY_URL`.

   Render's disk is ephemeral, so set `CLOUDINARY_URL` for photos. WebSockets work on Render as-is.
4. **Seed once:** run `npm run seed` locally with `MONGODB_URI` pointing at Atlas (or open a Render shell). Then sign in as the admin and **change the password**.
5. **Web on Vercel:** import the repo.
   - Root directory: `client`; framework: Vite.
   - Build: `npm run build`; output: `dist`.
   - Set `VITE_API_URL=https://<your-render-api>`.
   - [`client/vercel.json`](client/vercel.json) rewrites deep links to `index.html` and caches hashed assets for long periods.

Production hardening already in place:

- Helmet (HSTS, CSP-safe defaults, `nosniff`) and a strict CORS allow-list shared by HTTP and Socket.io.
- Body size limits and operator and prototype-key sanitising.
- Per-route rate limits with standard `RateLimit-*` headers.
- Structured pino logs with request ids and secret redaction.
- Graceful shutdown on SIGTERM: stop the scheduler and sockets, drain HTTP, close MongoDB and Redis.

---

## Requirements coverage

Every functional requirement in the SRS (FR-1 to FR-12) has an implementation and at least one test.

| Area | Where |
|---|---|
| FR-1 Auth & roles | `auth.service`, `middleware/auth`, `token.service`; client `Guards`, `AuthContext` |
| FR-2 Customers & vehicles | `user.service`, `vehicle.service`; Vehicles, VehicleHistory, Customers pages |
| FR-3 Appointments | `appointment.service` (SlotCounter), scheduler; BookAppointment, AppointmentsPage |
| FR-4 Job cards | `jobcard.service`; NewJob, JobsList, JobDetailPage |
| FR-5 Real-time tracking | `sockets/`, `SocketContext`; StatusStepper, StatusTimeline |
| FR-6 Estimates & approval | `estimate.service`; EstimatesPanel, EstimateEditor |
| FR-7 Mechanic workflow | DVI, notes, photos, transitions; MechanicQueue, Mechanics page |
| FR-8 Inventory | `inventory.service`; Inventory, PartDetail, reorder requests |
| FR-9 Invoicing & payments | `invoice.service` (PDFKit), `payment.service` (Stripe); InvoicesPage, InvoiceDetail, PayInvoice |
| FR-10 Notifications | `notification.service`, email/SMS; NotificationBell, NotificationsPage |
| FR-11 Feedback | `feedback.service`; FeedbackPanel, FeedbackPage |
| FR-12 Analytics | `analytics.service` (aggregations + cache); AdminDashboard charts |

Non-functional requirements:

- **Performance:** indexes, aggregation pipelines, Redis cache, route splitting (initial JS about 125 kB gzipped).
- **Security:** bcrypt, JWT revocation, validation, rate limits, Helmet, scoping.
- **Usability:** mobile-first layout with no overflow at 360 px; loading states and inline errors everywhere.
- **Reliability:** transactions, conditional updates, graceful Redis degradation, error boundaries.
- **Maintainability:** strict TypeScript, layered modules, lint-clean, tested.

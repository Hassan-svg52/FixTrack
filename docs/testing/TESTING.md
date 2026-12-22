# FixTrack: Testing, API Docs & CI

This covers Assignment 4, Q1 (CLO-04): web application and API testing.

FixTrack is tested in five layers. None of them touch your development or production data:

- Server tests run against an **in-memory MongoDB replica set** (database `fixtrack_test`) and a Redis mock.
- `npm run test:redis` repeats the Redis checks against a **real Redis server** (DB 15 only). CI runs it on a Redis 7 service.
- The Postman and Playwright runs each start their **own throwaway API** on a separate port.

| Layer | Tool | Where | Result |
|---|---|---|---|
| 1. Unit (backend) | Vitest | `server/tests/unit/` | 129 tests, 8 files ✅ |
| 1. Unit / component (frontend) | Vitest + React Testing Library | `client/tests/` | 107 tests, 11 files ✅ |
| 2. Integration (API) | Vitest + Supertest + mongodb-memory-server | `server/tests/integration/` | 266 tests, 6 files ✅ |
| 3. API contract | OpenAPI 3.1 + Swagger UI, Postman + Newman | `docs/api/`, `postman/` | 85 requests, 314 assertions, 0 failures ✅ |
| 4. End-to-end | Playwright (Chromium, desktop and 360 px mobile) | `e2e/` | 23 tests ✅ (also passes while the real app is running on :5173) |
| Redis (real server) | Vitest + Supertest + Redis 5/7 | `server/tests/integration/redis-real.test.ts` | 5 tests ✅ (cache hit + TTL, invalidation, rate limit, logout denylist, health) |
| 5. Coverage & CI | @vitest/coverage-v8, GitHub Actions | `.github/workflows/ci.yml` | thresholds enforced ✅ |

Grand total: **502 Vitest tests (395 server + 107 client), 85 Postman requests (314 assertions) and 23 Playwright tests, all passing.** Last full run: 23 Dec 2026, Node 24.24, Windows 11. Logs and screenshots of that run are in [`evidence/`](evidence/). The test cases, one per row with input, expected result and the test that runs it, are in [TEST-CASES.md](TEST-CASES.md). Redis, with its code, is written up in [REDIS.md](REDIS.md) (short Word version: [FixTrack-Redis.docx](FixTrack-Redis.docx)).

---

## Commands

Run every command from the repository root. You do not need to start MongoDB or Redis for any of them.

| Command | What it runs |
|---|---|
| `npm test` | All server tests, then all client tests |
| `npm run test:unit` | Server unit tests and client unit/component tests |
| `npm run test:integration` | Server API integration tests (Supertest) |
| `npm run test:coverage` | Server and client tests with coverage and thresholds |
| `npm run test:api` | Postman collection through Newman, against an isolated API on :5099 |
| `npm run test:e2e` | Playwright; it starts its own API (:5077) and web app (:5178) |
| `npm run test:e2e:ui` | Playwright in interactive UI mode |
| `npm run test:e2e:report` | Opens the last Playwright HTML report |
| `npm run test:all` | Coverage, then API tests, then E2E |
| `npm run api:sandbox` | A disposable seeded API on :5099, for running the collection in the Postman app |
| `npm run openapi -w server` | Regenerates `docs/api/openapi.json` from the live routers |
| `npm run postman:build` | Regenerates the Postman collection and environments |
| `npm run verify` | Typecheck, lint, tests, then build |

You can also run one workspace on its own:

- `npm run test:unit -w server`
- `npm run test:watch -w client`

The first Playwright run needs a browser: `npx playwright install chromium`.

---

## 1. Unit tests

### Backend (`server/tests/unit/`)

These test pure business logic with no database.

| File | Tests | Covers |
|---|---:|---|
| `job-workflow.test.ts` | 13 | Job-card state machine: graph properties, the role × status transition matrix (`allowedTransitionsFor`), scoping, socket payloads |
| `money-invoice.test.ts` | 20 | `round2`, estimate/invoice totals (tax, discounts, rounding), payment status (unpaid / partial / paid), money formatting (incl. Pakistani rupees, "Rs 88,160"), invoice scoping |
| `validators.test.ts` | 29 | Zod schemas: email, phone, password policy, plate, pagination limits, HTML stripping (`cleanText`); the auth, vehicle, job, estimate, appointment, payment and shop schemas |
| `middleware.test.ts` | 20 | Error handler mapping (Zod → 422, cast error → 400, duplicate key → 409, Mongoose validation), 404, body sanitising, `authenticate`, `authorize`, request ids |
| `cache-ratelimit-token.test.ts` | 12 | Redis cache read-through, invalidation, graceful degradation without Redis; rate limiter; JWT sign / verify / expiry / revocation |
| `dates-slots-helpers.test.ts` | 21 | Date bucketing, zero-filled series, appointment slot validation (past, too far ahead, closed day, outside hours) using fake timers, image sniffing, email templates, slugify |
| `scheduler-sms.test.ts` | 8 | Appointment-to-job scheduler (fake timers, mocked service); Twilio SMS with a stubbed `fetch` |
| `openapi.test.ts` | 6 | Every route is documented; the spec matches the real roles, bodies and params |

### Frontend (`client/tests/`)

These use jsdom and React Testing Library. `fetch` is stubbed; there is no backend.

| File | Tests | Covers |
|---|---:|---|
| `unit/format-validation.test.ts` | 26 | Money formatting (shop currency, PKR shown as "Rs 6,500" without paisa, invalid code fallback, abbreviations), dates and relative times, labels and initials, client-side email/phone/password rules that mirror the server |
| `unit/api.test.ts` | 10 | API client: bearer token, query strings, error envelope → `ApiError` with field messages, network failures, 204, a 401 ends the session (but a failed login does not), raw server errors never shown to users |
| `unit/constants.test.ts` | 3 | The client status flow matches the server's `JOB_FLOW` |
| `components/StatusStepper.test.tsx` | 5 | Current stage with a plain-language hint; accessible state (not colour alone); timestamps after a failed QC; closed and cancelled jobs |
| `components/Guards.test.tsx` | 10 | Signed-out visitors go to login and are remembered; no login flash while a stored session is verified; role guards; signed-in users kept off guest pages |
| `components/LoginForm.test.tsx` | 5 | Inline validation without an API call, wrong-credentials message, return to the requested page, demo-account fill, "signed out" explanation |
| `components/LoginRedirect.test.tsx` | 2 | Regression test: after sign-in the user lands on the page they asked for (see the bug note below) |
| `components/TransitionPanel.test.tsx` | 8 | Offers only the moves the server allows this user; QC-failure and closing labels; nothing rendered for closed or cancelled jobs; a reason is required to cancel; posts the transition and confirms with a toast; shows the server's refusal |
| `components/ui.test.tsx` | 20 | Field, Button, Badge, DataTable, QueryView (loading / error / empty), charts, the `useForm` hook |
| `components/EstimateEditor.test.tsx` | 11 | New estimate defaults (labour at Rs 2,500/h); validation messages (missing labour text, no part, zero hours, fractional part units, empty rate, no lines); part pricing from inventory with low-stock hint; live subtotal; add/remove/switch lines; POST for a new or add-on estimate and PUT for a revision (exact request body); server field errors shown in place |
| `components/InvoiceParts.test.tsx` | 7 | Balance meter (share paid, capped at 100 %); payment history newest first with method, source and reference; invoice totals with 16 % tax, deposit, payments and balance, hiding zero rows |

---

## 2. Integration tests (`server/tests/integration/`)

Each file boots the **real Express app** with Supertest. It connects to a fresh `mongodb-memory-server` replica set, so multi-document transactions really run, and uses the `memory://` Redis mock.

- `api-contract.test.ts` fails immediately if the connection is not the in-memory `fixtrack_test` database, so the suite can never pollute dev or prod data.
- Files run one at a time, and each file seeds its own data.

| File | Tests | Covers |
|---|---:|---|
| `api-contract.test.ts` | 173 | Every secured operation in the OpenAPI spec returns **401** when anonymous and **403** for each disallowed role (generated from the spec). Also covers: Swagger UI and the spec are served; malformed JSON → 400; body over 1 MB → 400; invalid ObjectId → 422; unknown id → 404; `limit=500` → 422; tampered JWT; `X-Request-Id` echo; CORS allow/deny; Mongo-operator login → 422; `runTransaction` commit and rollback |
| `auth-vehicles-appointments.test.ts` | 21 | Register, login and logout with session revocation; customer ownership isolation; vehicles; the booking capacity race (5 concurrent bookings, 2 places) |
| `job-lifecycle.test.ts` | 24 | Full job card flow (check-in → … → closed) with every precondition; estimates and add-on estimates; approval |
| `operations-analytics.test.ts` | 21 | Transactional stock deduction and oversell prevention; invoices, deposits, partial payments, PDF; notifications; analytics against raw aggregates; cache invalidation |
| `seed.test.ts` | 5 | Seed data spans every job stage; re-running is idempotent; no plaintext passwords; the status audit log is immutable; duplicate plates rejected regardless of formatting |

---

### Redis: cache, rate limiting and logout (`redis-real.test.ts`)

The app uses Redis for three things:

| Feature | Keys | What the test proves against a real Redis server |
|---|---|---|
| Cache-aside for analytics, inventory, categories, workload, vehicles | `c:<namespace>:v<n>:<key>` with a TTL | The key is written with a TTL; when the stored value is changed in Redis, the API returns the changed value, so the response really comes from Redis |
| Cache invalidation | `nsv:<namespace>` (version counter) | Creating a category bumps the version by 1, and the next read shows the new category |
| Rate limiting | `rl:<name>:<ip>` | 4 requests with a limit of 3 give 200, 200, 200, 429; the counter is 4 and expires with the window |
| Logout (token denylist) | `deny:<token id>` | After logout the key exists with a TTL no longer than the token's life, and the old token gets 401 `TOKEN_REVOKED` |

If Redis is down the app keeps working (cache bypassed, limits in memory); the unit tests cover that path.

Run it: start the app (`start.bat` or `npm run app`, which starts Redis on 127.0.0.1:6379), then `npm run test:redis`. It uses DB 15 and empties only that DB, so the app's cache in DB 0 is untouched (checked: 11 keys before and after). Measured on the running app: `GET /api/analytics/dashboard` took 0.312 s the first time and 0.011 s the second, from Redis.

---

## 3. API documentation and Postman

### Swagger UI / OpenAPI 3.1

The spec is **generated from the live Express routers**, not written by hand. It reads:

- each route's Zod schemas, turned into JSON Schema;
- its `authorize()` roles (exposed as `x-roles`);
- its rate limits.

Per-operation summaries and examples live in `server/src/docs/routeDocs.ts`, and a unit test fails if any route is left undocumented.

| What | URL / path |
|---|---|
| Swagger UI | http://localhost:5055/api/docs (also proxied at http://localhost:5173/api/docs) |
| Raw spec | http://localhost:5055/api/openapi.json |
| Committed copy | `docs/api/openapi.json` (62 paths, 78 operations) |
| Toggle | `API_DOCS_ENABLED=false` hides both URLs (for example, in production) |

To try a call in Swagger UI:

1. Run `POST /api/auth/login` with a demo account.
2. Copy `token`.
3. Click **Authorize** and paste the token. Protected calls then work.

### Postman

| File | Purpose |
|---|---|
| `postman/FixTrack.postman_collection.json` | 85 requests in 10 folders, with tests on every request |
| `postman/FixTrack.local.postman_environment.json` | `baseUrl = http://localhost:5055` (your running dev stack) |
| `postman/FixTrack.sandbox.postman_environment.json` | `baseUrl = http://localhost:5099` (the disposable `api:sandbox`) |
| `postman/build-collection.mjs` | Generator; run `npm run postman:build` after changing it |

The 10 folders, in run order:

- 00 Health
- 01 Auth
- 02 Role-based access
- 03 Vehicles
- 04 Appointments
- 05 Job card workflow
- 06 Estimates and approval
- 07 Repair, invoice and payment
- 08 Feedback and notifications
- 09 Edge cases and sign-out

**Variables.** Tokens and ids are chained through collection variables: `adminToken`, `vehicleId`, `jobId`, `estimateId`, `invoiceId` and so on.

**Assertions on every request:**

- status code;
- response time under 2 s;
- JSON shape;
- for errors, the `{ error: { code, message } }` envelope.

**Status codes checked:**

- **200 / 201** on the happy path.
- **400** for malformed JSON.
- **401** for a wrong password, an unknown email (the same 401, so accounts cannot be enumerated), no token, a tampered token, and a token used after logout.
- **403** when a customer opens the admin dashboard, confirms their own booking, moves their own job or records their own payment; when a mechanic approves an estimate for the customer or closes a job.
- **404** when another customer reads a vehicle, job or invoice (row-level isolation), and for an unknown route.
- **409** for a duplicate email, the same plate written differently, double booking, checking in twice, skipping workflow steps, editing an approved estimate, and rating a job twice.
- **422** for a weak password, a bad phone, an impossible vehicle year, a past booking date, an unknown status, a labour line without a rate, a rejection without a reason, a zero payment, a payment above the balance, an out-of-range rating, a malformed id, a page size over the cap, and a NoSQL operator in login.

Security headers are also checked.

> The collection creates records (customers, vehicles, jobs, invoices). Run it against the **sandbox**, not your persistent dev database.

---

## 4. End-to-end tests (`e2e/`)

Playwright starts an isolated stack (`playwright.config.ts`):

- an in-memory API on :5077 with fresh seed data;
- Vite on :5178;
- time zone `Asia/Karachi`.

Your `npm run dev` servers on :5055 and :5173 are untouched.

**Fixtures** (`e2e/fixtures.ts`):

- an API client that creates data directly, such as `freshJob` (a new customer, vehicle and job per test, so tests never share state);
- `signInPage`, which signs in by injecting a session and so skips the login form when it is not under test;
- unique number plates.

**Mocking:** `page.route()` serves fixed responses, patches real responses, and simulates 500 errors and offline mode, so these UI states are deterministic.

| Spec | Tests | Journey |
|---|---:|---|
| `auth.spec.ts` | 8 | Inline form validation, then the server error; each role (customer, mechanic, admin) signs in and lands on its own home; a visitor registers, adds a first vehicle and signs out; a customer cannot open admin pages, even by typing the URL; a signed-out visitor is returned to the requested page after sign-in; an expired session (mocked 401) signs the user out with an explanation |
| `booking.spec.ts` | 2 | A customer books a slot, the garage confirms it and checks the car in, creating a job card; the booking form explains what is missing |
| `repair-journey.spec.ts` | 2 | Live multi-role journey: admin assigns, mechanic inspects and writes the estimate, customer approves, the repair progresses through QC, admin invoices and takes payment, and the customer's status stepper and invoice update; plus the server refusing an illegal status jump even when the UI is bypassed |
| `payment.spec.ts` | 1 | A customer pays the balance online (demo checkout), sees the success page and the paid invoice; the admin sees it settled. Saves screenshots when `E2E_SHOTS=<folder>` is set |
| `mocked-states.spec.ts` | 4 | Exact revenue figures from a patched response, with an accessible table view; a 500 error, then a working Retry; offline (aborted requests) shows a message, not a blank page; a mocked empty list shows the empty state |
| `mobile.spec.ts` | 6 | 360 px phone: customer, mechanic and admin pages have no horizontal overflow; the job page fits and the menu drawer opens; the landing and sign-in pages fit |

On failure, Playwright keeps a trace, a screenshot and a video under `reports/e2e/artifacts/`.

---

## 5. Coverage

| Workspace | Statements | Branches | Functions | Lines | Thresholds (enforced) |
|---|---:|---:|---:|---:|---|
| Server (unit + integration) | **86.1 %** | **70.31 %** | **88.75 %** | **90.57 %** | 80 / 65 / 80 / 80 |
| Client (unit + component) | 21.55 % | 20.53 % | 16.82 % | 21.05 % | per folder: `lib/` 75 %, `hooks/` 80 %, `components/ui/` 55 % (statements) |

Client coverage by folder: `src/components/invoice` 100 %, `src/hooks` 89 %, `src/lib` 78 %, `src/components/charts` 65 %, `src/components/ui` 63 %, `src/components/job` 31 % (statements). Screenshots: [`evidence/coverage-server.png`](evidence/coverage-server.png), [`evidence/coverage-client.png`](evidence/coverage-client.png).

HTML reports are written to `server/coverage/index.html` and `client/coverage/index.html`. LCOV and `coverage-summary.json` are written alongside them.

### Gaps and why

**Client pages and job panels: low unit coverage, by design.** This covers:

- the page components in `src/pages/**`;
- the job panels: EstimateEditor, EstimatesPanel, DviPanel, PhotosPanel, AssignPanel, InvoicePanel, NotesPanel, FeedbackPanel;
- `AppShell`, `NotificationBell`, `SocketContext`, `ErrorBoundary` and `App.tsx`.

These are thin screens over the API. The Playwright journeys exercise them in a real browser against a real backend. V8 coverage is not collected from the browser, so they do not appear in the client percentages. The global client threshold is therefore a floor (18 %), and the stricter thresholds sit on the logic folders that unit tests own.

**Server, lowest coverage:**

| File | Gap |
|---|---|
| `config/redis.ts` (50 %) | The real Redis connection, reconnect and "no `REDIS_URL`" start-up paths; the tests use the mock |
| `controllers/shop.controller.ts` (53 % lines, 17 % branches) | Admin creating and renaming service categories, and `?all=true` listing |
| `services/feedback.service.ts` (62 %) | Listing feedback (`GET /api/feedback`), and the notification text for a rating without a comment |
| `services/user.service.ts` (51 % branches) | Duplicate email when an admin creates staff or customers; deactivating a mechanic (which revokes their sessions); workload including inactive mechanics |
| `services/appointment.service.ts` (50 % branches) | The "day full" vs "slot full" messages, invalid date keys, and a missing vehicle or service on booking |
| `controllers/vehicle.controller.ts` (0 % branches) | Staff reading a single vehicle (owner populated), and archiving a vehicle |
| `models/index.ts` (0 %) | A re-export barrel with no executable lines of its own |

**Not tested automatically:**

- real email (SMTP) and SMS delivery: both providers are stubbed or mocked;
- PDF visual layout: we only check that a valid PDF is returned;
- non-Chromium browsers;
- load and performance beyond the concurrency race tests.

### Bug found by the tests

The E2E auth journey caught a real bug. After signing in from a protected deep link (for example `/app/vehicles`), users landed on `/app` instead of the page they had asked for. Registration had the same race.

The cause: `signIn()` updated auth state urgently, while the router navigation ran as a transition, so the `GuestOnly` guard redirected first.

It was fixed in `Login.tsx`, `Register.tsx` and `Guards.tsx`. The regression is locked in by `client/tests/components/LoginRedirect.test.tsx`, which failed before the fix.

---

## 6. Continuous integration (`.github/workflows/ci.yml`)

CI runs on every push and every pull request. It uses Node 24 and `npm ci`, and a new push cancels the previous run on the same branch.

| Job | Steps |
|---|---|
| **quality** | Lint; typecheck (server, client, tests, e2e); production build; fails if `docs/api/openapi.json` or the Postman files are out of date with the code |
| **server-tests** | Starts a **Redis 7** service; unit tests; `npm run test:redis` (real Redis); then unit + integration with coverage (thresholds fail the job); coverage table in the job summary; `server-coverage` artifact (HTML, LCOV, JUnit) |
| **client-tests** | Vitest + RTL with coverage (thresholds enforced); summary table; `client-coverage` artifact |
| **api-tests** | `npm run test:api` (Newman against an isolated API); `postman-report` artifact (JUnit + JSON) |
| **e2e** | Installs Chromium, runs Playwright; `playwright-report` artifact (HTML report, traces, screenshots, videos) |
| **deploy** | Runs only on `main`, and only after **all five jobs pass**. Calls the Render and Vercel deploy hooks from repository secrets `RENDER_DEPLOY_HOOK_URL` and `VERCEL_DEPLOY_HOOK_URL`, and skips any that are not set |

There are no real secrets in the workflow. `JWT_SECRET` is a CI-only dummy value, and deploy hooks come from GitHub encrypted secrets.

---

## 7. Submission evidence checklist

Take each screenshot from a terminal or browser that shows the command and its result together.

| # | Evidence | How to produce it |
|---|---|---|
| 1 | Backend unit tests | `npm run test:unit -w server`: screenshot the file list and `129 passed` |
| 2 | Frontend unit/component tests | `npm run test -w client`: screenshot `107 passed` |
| 3 | Integration tests | `npm run test:integration`: screenshot `266 passed` |
| 4 | Coverage (terminal) | `npm run test:coverage`: screenshot both coverage tables |
| 5 | Coverage (HTML) | `open server/coverage/index.html` and `open client/coverage/index.html`: screenshot the overview, and one file drilled into, such as `services/jobcard.service.ts` |
| 6 | Swagger UI | With `npm run dev` running, open http://localhost:5055/api/docs. Screenshot the list of tags. Then log in through `POST /api/auth/login` → **Try it out**, click **Authorize**, run `GET /api/jobs`, and screenshot the 200 response |
| 7 | Postman (GUI) | Terminal 1: `npm run api:sandbox`. In Postman, import `postman/FixTrack.postman_collection.json` and `postman/FixTrack.sandbox.postman_environment.json`, select the **FixTrack (sandbox)** environment, then **Run collection**. Screenshot the Runner summary (85 requests, all tests passing), one request's **Test Results** tab, and the environment variables |
| 8 | Postman (CLI) | `npm run test:api`: screenshot the Newman summary table (`requests 85 / 0 failed`, `assertions 314 / 0 failed`) |
| 9 | E2E run | `npm run test:e2e`: screenshot `23 passed` |
| 10 | E2E report | `npm run test:e2e:report`: screenshot the HTML report, then open the repair journey and screenshot its steps |
| 11 | E2E interactive (optional) | `npm run test:e2e:ui`: run `repair-journey.spec.ts` and screenshot the timeline with the browser view |
| 11b | Redis | With the app running: `npm run test:redis` (screenshot `5 passed`), and `.tools\redis\redis-cli.exe keys "*"` (screenshot the cache keys) |
| 12 | Lint, typecheck, build | `npm run lint && npm run typecheck && npm run build`: screenshot the clean output |
| 13 | CI run | Push to GitHub. Under **Actions → CI → the run**, screenshot all jobs green and the dependency graph |
| 14 | CI coverage summary | In the run, open the **server-tests** and **client-tests** jobs and screenshot the coverage tables in the summary |
| 15 | CI artifacts | At the bottom of the run page, screenshot the artifact list (`server-coverage`, `client-coverage`, `postman-report`, `playwright-report`) |
| 16 | CI file | Screenshot `.github/workflows/ci.yml` in the editor or on GitHub |

Reports written locally (all git-ignored):

- `reports/postman/` (`junit.xml`, `summary.json`, `report.html`: the Newman HTML report)
- `reports/e2e/html/` and `reports/e2e/junit.xml`
- `server/coverage/` and `client/coverage/`
- `server/reports/junit.xml` and `client/reports/junit.xml`, written when `CI=true`

### Evidence already captured (`docs/testing/evidence/`)

From the run on 22 Dec 2026, with the real app (MongoDB + Redis) running at the same time:

| File | What it shows |
|---|---|
| `coverage-run.log` | `npm run test:coverage`: server 395/395 and client 107/107 passing, both coverage tables, thresholds met |
| `coverage-server.png`, `coverage-client.png` | The HTML coverage overviews |
| `postman-run.log`, `postman-junit.xml` | `npm run test:api`: Newman, 85 requests, 314 assertions, 0 failures |
| `postman-newman-report.html`, `postman-newman-report.png` | The Newman HTML report (login tokens replaced with `<jwt hidden>`) |
| `swagger-ui.png`, `swagger-ui-try-it.png` | Swagger UI at `/api/docs`, and a live `POST /api/auth/login` executed from it (200, token hidden) |
| `e2e-run.log`, `e2e-junit.xml`, `playwright-report.png` | `npm run test:e2e`: 23/23 passing, and the Playwright HTML report |
| `e2e/pay-1-dashboard.png` … `e2e/pay-5-admin-settled.png` | Screens captured by `payment.spec.ts` during the run |
| `app-login.png` | The running app's sign-in page |
| `redis-real-run.log` | `npm run test:redis`: 5/5 passing against the real Redis server |
| `redis-live.txt` | The running app's Redis: `PING`, version, the keys it wrote, a TTL, the health check, and the 0.312 s → 0.011 s timing |
| `terminal-1-server-tests.png` … `terminal-6-e2e.png`, `terminal-redis.png` | The terminal output of each command (`test:coverage`, `test:api`, `test:e2e`, `test:redis`), rendered from the real run of 23 Dec 2026. The Vite "ws proxy error" lines in the E2E output are a live-update socket closing when a test ends; no test failed |

Still to capture yourself: the Postman **app** Runner (item 7) and the GitHub Actions run (items 13–15).

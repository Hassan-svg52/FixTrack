# FixTrack: Test Cases

These are representative test cases for CLO-04 Q1. Each one is automated, and the last column names the test that runs it. The full suites hold many more checks (502 Vitest tests, 85 Postman requests with 314 assertions, and 23 Playwright tests). See [TESTING.md](TESTING.md) for how to run them.

Status is from the run on 22 Dec 2026 (logs in [`evidence/`](evidence/)).

Demo accounts (password `FixTrack@2026`): `admin@fixtrack.dev`, `imran@fixtrack.dev` (mechanic), `customer@fixtrack.dev`.

## 1. Unit tests (Vitest, React Testing Library)

| ID | Test case | Input / steps | Expected result | Automated by | Status |
|---|---|---|---|---|---|
| UT-01 | Job status rules | Ask which moves each role may make from each status | Only the allowed moves; no skipping stages | `server/tests/unit/job-workflow.test.ts` | Pass |
| UT-02 | Invoice totals with tax | Labour Rs 7,500 + parts Rs 68,500, tax 16 % | Tax Rs 12,160, total Rs 88,160 | `server/tests/unit/money-invoice.test.ts` | Pass |
| UT-03 | Payment status | Pay nothing, part, then all of the balance | unpaid → partial → paid | `server/tests/unit/money-invoice.test.ts` | Pass |
| UT-04 | Rupee formatting | `formatMoney(88160, 'PKR')` | `Rs 88,160` (no paisa) | `server/tests/unit/money-invoice.test.ts`, `client/tests/unit/format-validation.test.ts` | Pass |
| UT-05 | Input validation | Bad email, weak password, bad phone, plate, page size over the cap | Field-level error messages | `server/tests/unit/validators.test.ts` | Pass |
| UT-06 | Error handler | Zod error, bad id, duplicate key | 422, 400, 409 with the standard error shape | `server/tests/unit/middleware.test.ts` | Pass |
| UT-07 | Redis cache (mock) | Read the same key twice, then invalidate | Loader runs once; after invalidation it runs again | `server/tests/unit/cache-ratelimit-token.test.ts` | Pass |
| UT-08 | No Redis | Disconnect Redis, use cache and rate limiter | App keeps working: cache bypassed, limits kept in memory | `server/tests/unit/cache-ratelimit-token.test.ts` | Pass |
| UT-09 | Estimate form validation | Click **Save draft** with empty lines | "Describe the labour", "Choose a part"; nothing sent | `client/tests/components/EstimateEditor.test.tsx` | Pass |
| UT-10 | Estimate subtotal | 1 h × Rs 2,500 + 2 × Rs 9,500 oil | Subtotal Rs 21,500 | `client/tests/components/EstimateEditor.test.tsx` | Pass |
| UT-11 | Login form | Submit empty, then wrong password | Inline errors without an API call, then the server's message | `client/tests/components/LoginForm.test.tsx` | Pass |
| UT-12 | Route guards | Signed-out user opens `/app` | Sent to sign in, and returned afterwards | `client/tests/components/Guards.test.tsx` | Pass |

## 2. Integration tests (Supertest, in-memory MongoDB)

| ID | Test case | Input / steps | Expected result | Automated by | Status |
|---|---|---|---|---|---|
| IT-01 | Register | `POST /api/auth/register` with valid data | 201, JWT and profile, no password hash | `auth-vehicles-appointments.test.ts` | Pass |
| IT-02 | Duplicate email | Register the same email twice | 409 on the `email` field | `auth-vehicles-appointments.test.ts` | Pass |
| IT-03 | Role-based access | Customer tries to create a mechanic | 403; admin succeeds | `auth-vehicles-appointments.test.ts` | Pass |
| IT-04 | Customer isolation | Customer B reads customer A's vehicle | 404 | `auth-vehicles-appointments.test.ts` | Pass |
| IT-05 | No overbooking | 5 bookings at once for a slot with 2 places | Exactly 2 succeed | `auth-vehicles-appointments.test.ts` | Pass |
| IT-06 | No skipping stages | Move a job from Received straight to In Repair | 409, status unchanged | `job-lifecycle.test.ts` | Pass |
| IT-07 | Live status update | Mechanic changes status | Customer's socket gets the update within 2 s | `job-lifecycle.test.ts` | Pass |
| IT-08 | Stock never oversold | Concurrent confirmations for the last part | Only one succeeds; stock never negative | `job-lifecycle.test.ts` | Pass |
| IT-09 | Close and invoice | Admin closes the job | Invoice made in the same transaction, deposit deducted | `job-lifecycle.test.ts` | Pass |
| IT-10 | Partial payments | Pay Rs 30,000 of Rs 83,160, then the rest | Balance Rs 53,160, then 0 and status paid | `job-lifecycle.test.ts` | Pass |
| IT-11 | Online payment once | Stripe confirm and webhook both arrive | Payment applied exactly once | `payments.test.ts` | Pass |
| IT-12 | NoSQL injection | Body with `{"$gt": ""}` | Operators stripped or 422 | `operations-analytics.test.ts` | Pass |
| IT-13 | Every documented route | Call each route in the OpenAPI spec | Real roles, bodies and status codes match the spec | `api-contract.test.ts` | Pass |

## 3. Redis tests (real Redis server)

These run against a real Redis server (`npm run test:redis`, and the Redis 7 service in CI), not the mock.

| ID | Test case | Input / steps | Expected result | Automated by | Status |
|---|---|---|---|---|---|
| RD-01 | Live connection | `GET /api/health` | `redis: connected`; `PING` → `PONG` | `redis-real.test.ts` | Pass |
| RD-02 | Cache hit | Request the status snapshot, change the stored value in Redis, request again | Key has a TTL; 2nd response is the value from Redis | `redis-real.test.ts` | Pass |
| RD-03 | Cache invalidation | Create a service category | Namespace version +1; next read includes the new category | `redis-real.test.ts` | Pass |
| RD-04 | Rate limit | 4 requests with limit 3 | 200, 200, 200, 429; counter `rl:…` = 4 with an expiry | `redis-real.test.ts` | Pass |
| RD-05 | Logout | Log in, log out, reuse the token | `deny:<id>` key with a TTL ≤ token lifetime; token now 401 `TOKEN_REVOKED` | `redis-real.test.ts` | Pass |

## 4. API tests (Postman, Newman, Swagger UI)

| ID | Type | Request | Expected | Postman item | Status |
|---|---|---|---|---|---|
| API-01 | Success | Login as admin | 200 with a token, saved to the environment | 01 Auth › Login as admin | Pass |
| API-02 | Auth | Profile without a token | 401 | 01 Auth › Profile without a token | Pass |
| API-03 | Auth | Profile with a tampered token | 401 | 01 Auth › Profile with a tampered token | Pass |
| API-04 | Security | Wrong password vs unknown email | Same 401 message (no account enumeration) | 01 Auth | Pass |
| API-05 | Validation | Register with a weak password and bad phone | 422 with both field errors | 01 Auth | Pass |
| API-06 | Role | Customer opens the admin dashboard | 403 | 02 Role-based access | Pass |
| API-07 | Validation | Vehicle with an impossible year and negative mileage | 422 | 03 Vehicles | Pass |
| API-08 | Edge | Same plate written differently | 409 | 03 Vehicles | Pass |
| API-09 | Edge | Book a date in the past | 422 | 04 Appointments | Pass |
| API-10 | Edge | Check in the same booking twice | 409 | 04 Appointments | Pass |
| API-11 | Business rule | Skip straight to In Repair | 409 | 05 Job card workflow | Pass |
| API-12 | Business rule | Edit an approved estimate | 409 | 06 Estimates & approval | Pass |
| API-13 | Validation | Payment above the balance | 422 | 07 Repair, invoice & payment | Pass |
| API-14 | Success | Partial, then final payment | Invoice settled | 07 Repair, invoice & payment | Pass |
| API-15 | Edge | Malformed JSON, unknown route, page size over the cap | 400, JSON 404, 422 | 09 Edge cases | Pass |
| API-16 | Auth | Old token after logout | 401 | 09 Edge cases | Pass |
| API-17 | Docs | Swagger UI → `POST /api/auth/login` → Execute | 200 with the user profile | [`evidence/swagger-ui-try-it.png`](evidence/swagger-ui-try-it.png) | Pass |

Every request also checks a response time under 2 s and, for errors, the `{ error: { message, code, requestId } }` shape.

## 5. End-to-end tests (Playwright, with mocking)

| ID | Test case | Steps | Expected result | Spec | Status |
|---|---|---|---|---|---|
| E2E-01 | Sign-in validation | Submit an empty form, then a wrong password | Inline errors, then the server's message | `auth.spec.ts` | Pass |
| E2E-02 | Each role's home | Sign in as customer, mechanic, admin | Each lands on its own dashboard | `auth.spec.ts` | Pass |
| E2E-03 | Register | New visitor registers, adds a vehicle, signs out | Vehicle listed; signed out | `auth.spec.ts` | Pass |
| E2E-04 | Blocked admin page | Customer types an admin URL | Not allowed in | `auth.spec.ts` | Pass |
| E2E-05 | Expired session (mocked 401) | Mock a 401 on the next request | Signed out with an explanation | `auth.spec.ts` | Pass |
| E2E-06 | Booking | Customer books; admin confirms and checks in | A job card is created | `booking.spec.ts` | Pass |
| E2E-07 | Full repair journey | Admin assigns → mechanic estimates → customer approves → repair → QC → invoice → payment | Customer's tracker and invoice update live | `repair-journey.spec.ts` | Pass |
| E2E-08 | Online payment | Customer pays in two parts | Success page; paid invoice; admin sees it settled | `payment.spec.ts` | Pass |
| E2E-09 | Exact figures (mocked) | Patch the revenue response | Exact rupee figures and an accessible table | `mocked-states.spec.ts` | Pass |
| E2E-10 | Server error (mocked 500) | Return 500, then click Retry | Error message, then data | `mocked-states.spec.ts` | Pass |
| E2E-11 | Offline (mocked) | Abort all requests | A clear message, not a blank page | `mocked-states.spec.ts` | Pass |
| E2E-12 | Phone layout | 360 px screen for every role | No sideways scrolling; menu drawer opens | `mobile.spec.ts` | Pass |

## 6. Coverage and CI

| ID | Check | Expected | Where | Status |
|---|---|---|---|---|
| CI-01 | Server coverage thresholds | ≥ 80 % statements / 65 % branches / 80 % functions / 80 % lines | 86.05 / 70.13 / 88.72 / 90.54 | Pass |
| CI-02 | Client coverage threshold | ≥ 18 % statements | 21.55 % | Pass |
| CI-03 | GitHub Actions | Lint, typecheck, build, server tests (with a real Redis), client tests, Postman, Playwright all green before deploy | `.github/workflows/ci.yml` | Pass |

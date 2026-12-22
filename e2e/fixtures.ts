import { test as base, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * Shared fixtures:
 *  - `api`: a small typed client for the FixTrack API (through the same origin
 *    the browser uses), for arranging data quickly and deterministically.
 *  - `signIn`: puts a real session token into a page before it loads, so tests
 *    that are not about the login screen skip it.
 *  - `freshJob`: a brand-new customer with a vehicle and an open job card
 *    assigned to the demo mechanic. Every test gets its own, so tests never
 *    depend on each other or on mutable seed data.
 */
export const PASSWORD = 'FixTrack@2026';
export const DEMO = { admin: 'admin@fixtrack.dev', mechanic: 'imran@fixtrack.dev', customer: 'customer@fixtrack.dev' } as const;
export type Role = keyof typeof DEMO;
const TOKEN_KEY = 'fixtrack.session';

export interface Session {
  token: string;
  user: { _id: string; name: string; email: string; role: Role };
}

export class Api {
  constructor(private readonly request: APIRequestContext) {}

  async call<T = Record<string, unknown>>(token: string | null, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, data?: unknown): Promise<T> {
    const res = await this.request.fetch(`/api${path}`, {
      method,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      ...(data === undefined ? {} : { data }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok()) throw new Error(`${method} ${path} -> ${res.status()}: ${JSON.stringify(body)}`);
    return body as T;
  }

  login(email: string, password = PASSWORD) {
    return this.call<Session>(null, 'POST', '/auth/login', { email, password });
  }

  as(role: Role) {
    return this.login(DEMO[role]);
  }

  /** A new customer with a unique email, signed in. */
  async newCustomer(name = 'Sana Iqbal'): Promise<Session & { email: string }> {
    const email = `e2e.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.com`;
    const s = await this.call<Session>(null, 'POST', '/auth/register', { name, email, phone: '+92 300 5550101', password: 'Garage2026' });
    return { ...s, email };
  }
}

export const uniquePlate = (prefix = 'E2E') => `${prefix}-${String(Date.now()).slice(-5)}${Math.floor(Math.random() * 90 + 10)}`;

export async function signInPage(page: Page, token: string) {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [TOKEN_KEY, token] as const);
}

/** A second browser (separate storage) signed in as someone else, e.g. the mechanic watching alongside the customer. */
export async function openAs(browser: Browser, token: string, path: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, timezoneId: 'Asia/Karachi' });
  const page = await context.newPage();
  await signInPage(page, token);
  await page.goto(path);
  return { context, page };
}

export interface FreshJob {
  customer: Session & { email: string };
  admin: Session;
  mechanic: Session;
  vehicle: { _id: string; plateNumber: string };
  job: { _id: string; roNumber: string };
}

type Fixtures = {
  api: Api;
  signIn: (page: Page, who: Role | Session) => Promise<Session>;
  freshJob: FreshJob;
};

export const test = base.extend<Fixtures>({
  api: async ({ request }, use) => {
    await use(new Api(request));
  },

  signIn: async ({ api }, use) => {
    await use(async (page, who) => {
      const session = typeof who === 'string' ? await api.as(who) : who;
      await signInPage(page, session.token);
      return session;
    });
  },

  freshJob: async ({ api }, use) => {
    const [admin, mechanic] = await Promise.all([api.as('admin'), api.as('mechanic')]);
    const customer = await api.newCustomer();
    const { vehicle } = await api.call<{ vehicle: FreshJob['vehicle'] }>(customer.token, 'POST', '/vehicles', {
      plateNumber: uniquePlate(),
      make: 'Suzuki',
      model: 'Swift',
      year: 2021,
      mileage: 41000,
      color: 'Red',
    });
    const { job } = await api.call<{ job: FreshJob['job'] }>(admin.token, 'POST', '/jobs', {
      vehicleId: vehicle._id,
      reportedIssues: ['Grinding noise when braking', 'Steering pulls left'],
      odometer: 41250,
      mechanicIds: [mechanic.user._id],
    });
    await use({ customer, admin, mechanic, vehicle, job });
  },
});

export { expect };

/** True when the page can scroll sideways (a mobile layout bug). */
export async function hasHorizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
}

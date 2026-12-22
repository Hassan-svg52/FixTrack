import { expect, test } from './fixtures';

// The demo shop bills in Pakistani rupees, shown like the app does: "Rs 6,500".
const rs = (n: number) => new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', maximumFractionDigits: 0 }).format(n);

/**
 * Network mocking: makes data-dependent and failure states deterministic,
 * which real data cannot do reliably.
 */
test.describe('Admin dashboard with mocked API responses (FR-12)', () => {
  test('shows exact revenue figures and an accessible table view', async ({ page, signIn }) => {
    await page.route('**/api/analytics/dashboard**', async (route) => {
      const real = await route.fetch();
      const json = await real.json();
      json.revenue.total = 12345.67;
      json.revenue.paidInvoices = 7;
      json.revenue.series = Array.from({ length: 7 }, (_, i) => ({ period: new Date(2026, 5, 1 + i).toISOString(), revenue: [0, 1500, 0, 4200, 3100, 0, 3545.67][i], invoices: [0, 1, 0, 3, 2, 0, 1][i] }));
      await route.fulfill({ response: real, json });
    });
    await signIn(page, 'admin');
    await page.goto('/app');

    await expect(page.getByText(rs(12345.67))).toBeVisible();
    const revenue = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Revenue', exact: true }) });
    await revenue.getByRole('button', { name: 'Table' }).click();
    await expect(revenue.getByRole('row')).toHaveCount(8); // header + 7 periods, zero days included
    await expect(revenue.getByRole('cell', { name: rs(4200) })).toBeVisible();
  });

  test('shows a retryable error when the API fails, then recovers', async ({ page, signIn }) => {
    let failing = true;
    await page.route('**/api/analytics/dashboard**', (route) =>
      failing ? route.fulfill({ status: 500, json: { error: { message: 'Something went wrong on our side. Please try again.', code: 'INTERNAL_ERROR', requestId: 'e2e' } } }) : route.continue(),
    );
    await signIn(page, 'admin');
    await page.goto('/app');

    const alert = page.getByRole('alert').filter({ hasText: 'Something went wrong on our side' });
    await expect(alert).toBeVisible({ timeout: 20_000 }); // after the client's automatic retries
    failing = false;
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Revenue', exact: true })).toBeVisible();
  });
});

test('an offline network shows a clear message instead of a blank page', async ({ page, signIn }) => {
  await signIn(page, 'mechanic');
  await page.route('**/api/inventory**', (route) => route.abort('internetdisconnected'));
  await page.goto('/app/inventory');
  await expect(page.getByText('Cannot reach the server. Check your connection and try again.')).toBeVisible({ timeout: 20_000 });
});

test('an empty list shows a helpful empty state (mocked)', async ({ page, signIn }) => {
  await page.route('**/api/notifications**', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: { items: [], total: 0, unread: 0, page: 1, limit: 20 } }) : route.continue(),
  );
  await signIn(page, 'customer');
  await page.goto('/app/notifications');
  await expect(page.getByText(/no notifications|all caught up|nothing here/i).first()).toBeVisible();
});

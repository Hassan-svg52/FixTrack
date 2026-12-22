import { expect, hasHorizontalOverflow, test, type Role } from './fixtures';

/** NFR-3.1: usable on a 360 px phone with no sideways scrolling. Runs in the mobile-chromium project. */
const pages: Record<Role, string[]> = {
  customer: ['/app', '/app/vehicles', '/app/book', '/app/appointments', '/app/invoices', '/app/notifications', '/app/profile'],
  mechanic: ['/app', '/app/jobs', '/app/inventory'],
  admin: ['/app', '/app/jobs', '/app/jobs/new', '/app/appointments', '/app/customers', '/app/inventory', '/app/invoices', '/app/settings'],
};

for (const [role, paths] of Object.entries(pages) as [Role, string[]][]) {
  test(`${role} pages fit a 360 px screen`, async ({ page, signIn }) => {
    await signIn(page, role);
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await hasHorizontalOverflow(page), `${role} ${path} scrolls sideways`).toBe(false);
    }
  });
}

test('the invoice and checkout pages fit a phone (FR-9.2)', async ({ page, api, signIn }) => {
  const customer = await api.as('customer');
  const { items } = await api.call<{ items: { _id: string; balance: number }[] }>(customer.token, 'GET', '/invoices');
  const open = items.find((i) => i.balance > 0)!;
  await signIn(page, customer);
  for (const path of [`/app/invoices/${open._id}`, `/app/invoices/${open._id}/pay`]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await hasHorizontalOverflow(page), `${path} scrolls sideways`).toBe(false);
  }
});

test('the job page fits a phone and the menu drawer opens', async ({ page, signIn, freshJob }) => {
  await signIn(page, freshJob.customer);
  await page.goto(`/app/jobs/${freshJob.job._id}`);
  await expect(page.getByText('Stage 1 of 8')).toBeVisible();
  expect(await hasHorizontalOverflow(page)).toBe(false);

  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('link', { name: 'My vehicles' })).toBeVisible();
  await page.getByRole('button', { name: 'Close menu' }).click();
});

test('the landing and sign-in pages fit a phone', async ({ page }) => {
  for (const path of ['/', '/login', '/register']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(await hasHorizontalOverflow(page), path).toBe(false);
  }
});

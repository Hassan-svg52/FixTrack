import { DEMO, PASSWORD, expect, test, uniquePlate } from './fixtures';

test.describe('Authentication and access (FR-1)', () => {
  test('validates the sign-in form inline, then shows the server error', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Enter your email')).toBeVisible();
    await expect(page.getByText('Enter your password')).toBeVisible();

    await page.getByLabel('Email').fill(DEMO.admin);
    await page.getByLabel('Password').fill('WrongPassword1');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Incorrect email or password.' })).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  for (const [role, heading] of [
    ['admin', 'Workshop overview'],
    ['mechanic', /^Queue — Imran/],
    ['customer', /^Hello, /],
  ] as const) {
    test(`${role} signs in through the form and lands on their own home`, async ({ page }) => {
      await page.goto('/login');
      await page.getByLabel('Email').fill(DEMO[role]);
      await page.getByLabel('Password').fill(PASSWORD);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/app$/);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    });
  }

  test('a visitor registers, adds their first vehicle and signs out', async ({ page }) => {
    const email = `e2e.reg.${Date.now()}@example.com`;
    const plate = uniquePlate('REG');

    await page.goto('/register');
    await page.getByLabel('Full name').fill('Bilal Ahmed');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Mobile number').fill('+92 333 1234567');
    await page.getByLabel(/^Password/).fill('Garage2026'); // label also holds the required-field marker
    await page.getByLabel('Confirm password').fill('Garage2026');
    await page.getByRole('button', { name: 'Create account' }).click();

    // New customers are taken straight to "Add a vehicle".
    await expect(page).toHaveURL(/\/app\/vehicles\?new=1/);
    const dialog = page.getByRole('dialog', { name: 'Add a vehicle' });
    await dialog.getByLabel('Number plate').fill(plate.toLowerCase());
    await dialog.getByLabel('Make').fill('Honda');
    await dialog.getByLabel('Model').fill('City');
    await dialog.getByLabel('Year').fill('2020');
    await dialog.getByLabel('Mileage (km)').fill('35000');
    await dialog.getByRole('button', { name: 'Add vehicle' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText(plate, { exact: true })).toBeVisible(); // stored upper-case

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/app/vehicles');
    await expect(page).toHaveURL(/\/login/); // the token was revoked, not just forgotten
  });

  test('a customer cannot open admin pages, even by typing the URL', async ({ page, signIn }) => {
    await signIn(page, 'customer');
    for (const path of ['/app/settings', '/app/customers', '/app/inventory', '/app/jobs/new']) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/app$/);
    }
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' })).toHaveCount(0);
  });

  test('signed-out visitors are sent to sign in and returned afterwards', async ({ page }) => {
    await page.goto('/app/invoices');
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel('Email').fill(DEMO.customer);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/app\/invoices$/);
  });

  test('an expired session (mocked 401) signs the user out with an explanation', async ({ page, signIn }) => {
    await signIn(page, 'customer');
    await page.goto('/app/vehicles');
    await expect(page.getByRole('heading', { level: 1, name: 'My vehicles' })).toBeVisible();

    // Simulate the token expiring server-side: from now on every API call answers 401.
    await page.route('**/api/**', (route) =>
      route.fulfill({ status: 401, json: { error: { message: 'Your session has expired. Please sign in again.', code: 'TOKEN_EXPIRED', requestId: 'e2e' } } }),
    );
    // Opening a vehicle's history needs fresh data (nothing cached), so it hits the API.
    await page.getByRole('link', { name: 'Service history' }).first().click();

    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText('Your session ended. Please sign in again.')).toBeVisible();
  });
});

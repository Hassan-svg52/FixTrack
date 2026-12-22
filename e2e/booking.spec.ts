import { expect, openAs, test, uniquePlate } from './fixtures';

test.describe('Booking an appointment (FR-3)', () => {
  test('customer books a slot, the garage confirms and checks the car in', async ({ page, browser, api, signIn }) => {
    const name = `Booker ${Date.now().toString().slice(-6)}`;
    const customer = await api.newCustomer(name);
    const plate = uniquePlate('BK');
    await api.call(customer.token, 'POST', '/vehicles', { plateNumber: plate, make: 'Toyota', model: 'Yaris', year: 2018, mileage: 70000 });

    // Customer books through the UI.
    await signIn(page, customer);
    await page.goto('/app/book');
    await page.getByRole('radiogroup', { name: 'Service' }).getByRole('radio').first().click();
    await page.getByRole('radiogroup', { name: 'Date' }).getByRole('radio').nth(1).click();
    const slot = page.getByRole('radiogroup', { name: 'Time slot' }).getByRole('radio').and(page.locator(':enabled')).first();
    await slot.click();
    await expect(slot).toHaveAttribute('aria-checked', 'true');
    await page.getByLabel('Notes').fill('Engine light on since Monday');
    await page.getByRole('button', { name: 'Request appointment' }).click();

    await expect(page).toHaveURL(/\/app\/appointments$/);
    await expect(page.getByRole('status').filter({ hasText: 'Appointment requested' })).toBeVisible();
    const myRow = page.getByRole('row').filter({ hasText: plate });
    await expect(myRow.getByText('Pending')).toBeVisible();

    // Admin confirms in a separate browser.
    const admin = await api.as('admin');
    const { page: adminPage, context } = await openAs(browser, admin.token, '/app/appointments');
    const row = adminPage.getByRole('row').filter({ hasText: name });
    await row.getByRole('button', { name: 'Confirm' }).click();
    const dialog = adminPage.getByRole('dialog', { name: 'Confirm appointment' });
    await dialog.getByLabel('Note to customer (optional)').fill('See you then');
    await dialog.getByRole('button', { name: 'Confirm appointment' }).click();
    await expect(row).toHaveCount(0); // leaves the admin's default "Pending" view
    await adminPage.getByRole('radiogroup', { name: 'Filter appointments' }).getByRole('radio', { name: 'Confirmed' }).click();
    await expect(row.getByText('Confirmed')).toBeVisible();

    // The customer sees the change (the list refetches on focus/navigation).
    await page.reload();
    await expect(myRow.getByText('Confirmed')).toBeVisible();
    await expect(myRow.getByText('See you then')).toBeVisible();

    // Check-in turns the booking into a job card and opens it.
    await row.getByRole('button', { name: 'Check in' }).click();
    await expect(adminPage).toHaveURL(/\/app\/jobs\/[a-f0-9]{24}$/);
    await expect(adminPage.getByRole('heading', { level: 1, name: /^RO-\d{6}$/ })).toBeVisible();
    await expect(adminPage.getByText('Stage 1 of 8')).toBeVisible();
    await context.close();
  });

  test('the booking form explains what is missing', async ({ page, api, signIn }) => {
    const customer = await api.newCustomer();
    await api.call(customer.token, 'POST', '/vehicles', { plateNumber: uniquePlate('BV'), make: 'Kia', model: 'Picanto', year: 2022, mileage: 9000 });
    await signIn(page, customer);
    await page.goto('/app/book');
    await page.getByRole('button', { name: 'Request appointment' }).click();
    await expect(page.getByText('Choose a service')).toBeVisible();
    await expect(page.getByText('Choose a date')).toBeVisible();
  });
});

import type { Page } from '@playwright/test';
import { expect, openAs, test } from './fixtures';

/**
 * FR-9.2 — the customer pays an invoice online. The e2e stack has no Stripe keys,
 * so the checkout runs in demo mode: the full flow (amount choice, validation,
 * server-side balance update, receipt, admin view) without a card form.
 * The seed gives Ali Raza one unpaid invoice; no other test touches it.
 */
const shot = async (page: Page, name: string) => {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true });
};

test('customer pays an invoice online in two parts; the admin sees it live (FR-9.2)', async ({ page, browser, api, signIn }) => {
  test.setTimeout(90_000);
  const michael = await api.login('ali.raza@example.com');
  const admin = await api.as('admin');
  const { items } = await api.call<{ items: { _id: string; invoiceNumber: string; balance: number }[] }>(michael.token, 'GET', '/invoices?paymentStatus=unpaid');
  const invoice = items[0]!;
  const balance = invoice.balance;
  // The demo shop bills in Pakistani rupees, shown like the app does: "Rs 6,500".
  const rs = (n: number) => new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', maximumFractionDigits: 0 }).format(n);

  // The dashboard puts the open balance up front.
  await signIn(page, michael);
  await page.goto('/app');
  const due = page.getByRole('region', { name: 'Payment due' });
  await expect(due).toContainText(rs(balance));
  await shot(page, 'pay-1-dashboard');
  await due.getByRole('link', { name: `Pay ${rs(balance)}` }).click();

  // Checkout: demo notice, full balance preselected, order summary.
  await expect(page.getByRole('heading', { level: 1, name: 'Pay invoice' })).toBeVisible();
  await expect(page.getByText('Demo mode: Stripe is not connected yet')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Full balance/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', { name: `Pay ${rs(balance)}` })).toBeVisible();
  await shot(page, 'pay-2-checkout');

  // A part payment below the online minimum is explained inline, then a valid one goes through.
  await page.getByRole('radio', { name: /Part payment/ }).click();
  const amount = page.getByLabel('Amount to pay');
  await amount.fill('0.2');
  await amount.blur();
  await expect(page.getByText(/minimum online payment/)).toBeVisible();
  await amount.fill('50');
  await page.getByRole('button', { name: `Pay ${rs(50)}` }).click();

  await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
  const remaining = Math.round((balance - 50) * 100) / 100;
  const receipt = page.locator('main dl');
  await expect(receipt).toContainText(`Remaining balance${rs(remaining)}`);
  await expect(receipt.getByText(/^DEMO-[0-9A-F]{12}$/)).toBeVisible();
  // The live notification arrives too.
  await expect(page.getByText(`Payment confirmed for ${invoice.invoiceNumber}`)).toBeVisible();
  await shot(page, 'pay-3-success');

  // The admin's invoice page shows the online payment without a reload.
  const adminView = await openAs(browser, admin.token, `/app/invoices/${invoice._id}`);
  await expect(adminView.page.getByText('Partially paid')).toBeVisible();
  await expect(adminView.page.getByText(/Online · demo/)).toBeVisible();

  // Second payment settles it, from the invoice page.
  await page.getByRole('link', { name: 'View invoice' }).click();
  await expect(page.getByText('Balance due').first()).toBeVisible();
  // The invoice still shows who and what it is for after the payment updated it.
  await expect(page.getByRole('main').getByText('Ali Raza')).toBeVisible();
  await expect(page.getByRole('link', { name: /^RO-\d{6}$/ })).toBeVisible();
  await shot(page, 'pay-4-invoice');
  await page.getByRole('link', { name: `Pay ${rs(remaining)}` }).click();
  await page.getByRole('button', { name: `Pay ${rs(remaining)}` }).click();
  await expect(page.getByText(/invoice is now settled/)).toBeVisible();

  await expect(adminView.page.getByText('Paid in full')).toBeVisible({ timeout: 5_000 });
  await shot(adminView.page, 'pay-5-admin-settled');
  await adminView.context.close();

  // Nothing left to pay: the checkout says so instead of offering another charge.
  await page.goto(`/app/invoices/${invoice._id}/pay`);
  await expect(page.getByText('This invoice is already paid')).toBeVisible();
});

import type { Page } from '@playwright/test';
import { expect, openAs, test } from './fixtures';

/**
 * The core promise of FixTrack: the customer watches their repair move through
 * every stage live, approves the estimate, and receives an invoice, while the
 * mechanic and admin work in their own browsers.
 */
/** The badge in the Invoice panel's header (the body also has a "Paid" row once money comes in). */
const invoiceBadge = (page: Page, text: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: 'Invoice', exact: true }) }).locator('header').getByText(text, { exact: true });

async function move(page: Page, button: RegExp | string) {
  await page.getByRole('button', { name: button }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

test('live repair journey across customer, mechanic and admin (FR-4/5/6/9)', async ({ page, browser, api, signIn, freshJob }) => {
  test.setTimeout(150_000);
  const { customer, mechanic, admin, job } = freshJob;

  // Customer opens their job and keeps the page open the whole time.
  await signIn(page, customer);
  await page.goto(`/app/jobs/${job._id}`);
  await expect(page.getByRole('heading', { level: 1, name: job.roNumber })).toBeVisible();
  await expect(page.getByText('Stage 1 of 8')).toBeVisible();
  await expect(page.getByText('Live — updates appear automatically')).toBeVisible();
  await expect(page.getByRole('button', { name: /Move to/ })).toHaveCount(0); // customers cannot move jobs

  // Mechanic diagnoses in another browser; the customer's page updates without a reload.
  const mech = await openAs(browser, mechanic.token, `/app/jobs/${job._id}`);
  await mech.page.getByRole('button', { name: /Move to Diagnosed/ }).click();
  await mech.page.getByRole('dialog').getByLabel(/Note/).fill('Front pads worn to 2 mm');
  await mech.page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(mech.page.getByRole('status').filter({ hasText: 'Moved to Diagnosed' })).toBeVisible();
  await expect(page.getByText('Stage 2 of 8')).toBeVisible({ timeout: 5_000 });

  // Estimate is drafted and sent (arranged through the API to keep the test focused on the customer side).
  const { estimate } = await api.call<{ estimate: { _id: string; total: number } }>(mechanic.token, 'POST', `/jobs/${job._id}/estimates`, {
    lineItems: [
      { type: 'labor', description: 'Replace front brake pads', qty: 1.5, unitPrice: 40 },
      { type: 'labor', description: 'Wheel alignment', qty: 1, unitPrice: 30 },
    ],
  });
  await api.call(mechanic.token, 'POST', `/estimates/${estimate._id}/send`);

  // The customer is asked to approve, live.
  await expect(page.getByText('Stage 3 of 8')).toBeVisible({ timeout: 5_000 });
  await expect(page.getByText('Your approval is needed')).toBeVisible();
  await page.getByRole('button', { name: /^Approve / }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve estimate' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Estimate approved' })).toBeVisible();
  await expect(page.getByText('Stage 4 of 8')).toBeVisible();

  // Mechanic works the job through repair and QC; the customer follows along.
  await move(mech.page, /Move to In Repair/);
  await expect(page.getByText('Stage 5 of 8')).toBeVisible({ timeout: 5_000 });
  await move(mech.page, /Move to Quality Check/);
  await move(mech.page, /Move to Ready for Pickup/);
  await expect(page.getByText('Stage 7 of 8')).toBeVisible({ timeout: 5_000 });
  await expect(mech.page.getByText('The next step is performed by an admin.')).toBeVisible();

  // Admin closes the job: the invoice is generated in the same transaction, then paid.
  const adm = await openAs(browser, admin.token, `/app/jobs/${job._id}`);
  await move(adm.page, /Deliver & close/);
  await expect(invoiceBadge(adm.page, 'Unpaid')).toBeVisible(); // generated in the same transaction as the close
  await adm.page.getByRole('button', { name: 'Record payment' }).click();
  const pay = adm.page.getByRole('dialog', { name: /Record payment/ });
  await expect(pay.getByLabel('Amount received')).toHaveValue(/\d+\.\d{2}/); // pre-filled with the balance
  await pay.getByRole('button', { name: 'Record payment' }).click();
  await expect(adm.page.getByRole('status').filter({ hasText: 'Payment recorded' })).toBeVisible();
  await expect(invoiceBadge(adm.page, 'Paid')).toBeVisible();

  // Customer sees the job delivered and the paid invoice, and downloads the PDF.
  await expect(page.getByText('Stage 8 of 8')).toBeVisible({ timeout: 5_000 });
  await page.reload();
  await expect(invoiceBadge(page, 'Paid')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF' }).click();
  expect((await download).suggestedFilename()).toMatch(/^INV-\d{4}-\d{6}\.pdf$/);

  await mech.context.close();
  await adm.context.close();
});

test('the server refuses an illegal jump even if the UI is bypassed (FR-4.4)', async ({ api, freshJob }) => {
  const res = await api.call(freshJob.admin.token, 'POST', `/jobs/${freshJob.job._id}/transition`, { to: 'ready_for_pickup' }).catch((e: Error) => e.message);
  expect(res).toContain('409');
  expect(res).toContain('INVALID_TRANSITION');
});

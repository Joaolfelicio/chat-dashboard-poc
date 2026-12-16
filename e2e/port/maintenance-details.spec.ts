import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Fleet maintenance', exact: true }).click();
  await expect(page.getByText('111 jobs')).toBeVisible();
});

test('opens blocked work by keyboard and restores focus to its row', async ({ page }) => {
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Filter field').selectOption('deadlineState');
  await page.getByLabel('Filter value').selectOption('overdue');
  await page.getByRole('button', { name: 'Apply filter' }).click();
  await expect(page.getByText('2 jobs')).toBeVisible();
  const opener = page.getByRole('button', { name: /Bike 40.*Replace a brake assembly/ });
  await opener.press('Enter');
  const detail = page.getByRole('complementary', { name: 'Bike 40' });
  await expect(detail.getByRole('heading', { name: 'Bike 40' })).toBeFocused();
  await expect(detail.getByText('Blocked', { exact: true })).toBeVisible();
  await expect(detail.getByText('Overdue', { exact: true })).toBeVisible();
  await expect(detail.getByText('Waiting for Brake assembly')).toBeVisible();
  await expect(detail.getByText('Waiting on Brake assembly. The job is overdue.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(page.getByText('2 jobs')).toBeVisible();
});

test('a failed job read preserves the queue and can be retried', async ({ page }) => {
  await page.route('**/jobs/job-42', route => route.fulfill({ status: 503, body: 'Unavailable' }), { times: 1 });
  await page.getByRole('region', { name: 'My priorities' })
    .getByRole('button', { name: /Return an electric bike/ }).click();
  await expect(page.getByRole('alert')).toHaveText(/Could not open job details/);
  await expect(page.getByText('111 jobs')).toBeVisible();
  await page.getByRole('button', { name: 'Retry detail' }).click();
  const detail = page.getByRole('complementary', { name: 'Bike 42' });
  await expect(detail.getByRole('strong').filter({ hasText: 'Confirm the battery shipment' })).toBeVisible();
  await detail.getByRole('button', { name: 'Close job details' }).click();
  await expect(detail).toHaveCount(0);
});

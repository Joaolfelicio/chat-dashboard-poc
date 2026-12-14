import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Fleet maintenance', exact: true }).click();
  await expect(page.getByText('111 jobs')).toBeVisible();
});

test('keyboard selection finds an assignee beyond the current page', async ({ page }) => {
  const queue = page.getByRole('region', { name: 'All accessible work' });
  await expect(queue.getByRole('rowheader').filter({ hasText: 'Bike 100' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Assignees', exact: true }).press('Enter');
  await page.getByRole('searchbox', { name: 'Search name' }).fill('Morgan');
  const candidate = page.getByRole('button', { name: /Morgan Lee/ });
  await expect(candidate).toHaveCount(1);
  await candidate.press('Enter');
  await expect(queue.getByText('100 jobs')).toBeVisible();
  await expect(queue.getByText('Page 1 of 10')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear Assignee filter' })).toHaveText('Assignee (1) ×');
});

test('explicit groups, sorting, and filtering preserve unrelated settings', async ({ page }) => {
  await page.getByRole('button', { name: 'Assignees', exact: true }).click();
  await page.getByLabel('Name match').selectOption('contains');
  await page.getByRole('searchbox', { name: 'Search name' }).fill('Morgan');
  await page.getByRole('button', { name: 'Apply all 3 matches' }).click();
  await expect(page.getByText('103 jobs')).toBeVisible();
  await page.getByLabel('Sort field').selectOption('dueDate');
  await expect(page.getByLabel('Sort field')).toHaveValue('dueDate');
  await page.getByLabel('Sort direction').selectOption('descending');
  await expect(page.getByLabel('Sort direction')).toHaveValue('descending');
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Filter field').selectOption('deadlineState');
  await page.getByLabel('Filter value').selectOption('overdue');
  await page.getByRole('button', { name: 'Apply filter' }).click();
  await expect(page.getByText('2 jobs')).toBeVisible();
  await expect(page.getByLabel('Sort direction')).toHaveValue('descending');
  await expect(page.getByRole('button', { name: 'Clear Assignee filter' })).toBeVisible();
});

test('an assignee lookup failure preserves the committed queue', async ({ page }) => {
  await page.route('**/api/dashboard/assignees', route => route.fulfill({ status: 503, body: 'Unavailable' }));
  await page.getByRole('button', { name: 'Assignees', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(/Could not look up assignees/);
  await expect(page.getByText('111 jobs')).toBeVisible();
});

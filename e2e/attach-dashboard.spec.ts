import { expect, test } from '@playwright/test';

test('new chat attaches the verified bike-share preset on selection', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
  const picker = page.getByRole('region', { name: 'Dashboards' });
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await expect(picker).toBeVisible();
  await picker.getByRole('button', { name: 'Close picker' }).click();
  await expect(page.getByRole('heading', { name: 'Bike-share trips' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  const request = page.waitForRequest('/api/dashboard');
  await picker.getByRole('button', { name: 'Bike-share trips' }).click();
  expect((await request).method()).toBe('QUERY');
  await expect(page.getByRole('heading', { name: 'Bike-share trips' })).toBeVisible();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');
  await expect(page.getByTestId('metric')).toHaveCount(4);
  await expect(page.getByTestId('dashboard-chart')).toHaveCount(5);
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(8);

  await page.getByRole('button', { name: 'Browse dashboards' }).click();
  await picker.getByRole('button', { name: 'Bike-share trips' }).click();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');
});

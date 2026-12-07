import { expect, test } from '@playwright/test';
import { attach, openChat, openDashboard, send } from '../flows';

test('existing workspace narrows the June Union dashboard and keeps its state on clarification', async ({ page }) => {
  await attach(page);
  await send(page, 'Show June trips from Union');
  await openDashboard(page);
  const matching = page.getByTestId('metric-matching-trips');
  await expect(matching).toHaveText('60');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Page 2 of 8')).toBeVisible();

  const query = page.waitForRequest(request =>
    request.method() === 'QUERY' && request.url().endsWith('/api/dashboard'));
  await send(page, 'electric bike');
  expect((await query).postDataJSON()).toMatchObject({
    page: 1,
    filters: { station: 'union', dateFrom: '2026-06-01', dateTo: '2026-06-30', bikeType: 'e-bike' },
  });
  await openChat(page);
  const reply = page.locator('.assistant-message').last();
  await reply.getByText('Response details', { exact: true }).click();
  await expect(reply.getByText('C# parser', { exact: true })).toBeVisible();
  await openDashboard(page);
  await expect(matching).toHaveText('24');
  await expect(page.getByText('Page 1 of 3')).toBeVisible();
  for (const filter of ['From Union', 'June', 'E-bike']) {
    await expect(page.getByRole('button', { name: `Remove ${filter} filter` })).toBeVisible();
  }

  let queryCount = 0;
  page.on('request', request => { if (request.method() === 'QUERY') queryCount++; });
  await send(page, 'Show rides from Makret on Monday.');
  await expect(page.getByText(/Which departure station|Which dashboard change/)).toBeVisible();
  await openDashboard(page);
  await expect(matching).toHaveText('24');
  expect(queryCount).toBe(0);

  await page.getByRole('button', { name: 'Remove E-bike filter' }).click();
  await expect(matching).toHaveText('60');
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Bike type', { exact: true }).selectOption('e-bike');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(matching).toHaveText('24');
});

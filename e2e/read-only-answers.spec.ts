import { expect, test } from '@playwright/test';
import { attach, openDashboard, send } from './flows';

test('read-only answers preserve the view and a ranked result can be opened', async ({ page }) => {
  await attach(page);
  await send(page, 'Show trips from Market on Mondays');
  await expect(page.getByText('Updated filters. 21 matching trips.')).toBeVisible();
  await send(page, 'Go to page 3');
  await expect(page.getByText('Opened page 3.')).toBeVisible();
  await openDashboard(page);
  const rows = page.getByRole('table').locator('tbody');
  const originalRows = await rows.innerText();
  let refreshes = 0;
  page.on('request', request => {
    if (request.method() === 'QUERY' && request.url().endsWith('/api/dashboard')) refreshes++;
  });

  await send(page, 'How many rides are in this view?');
  await expect(page.getByText(/21 trips matched/)).toBeVisible();
  await send(page, 'What are the three longest trips in this view?');
  await expect(page.getByText(/Trip #69 · 51 min/)).toBeVisible();
  await send(page, 'Open the second one.');
  const details = page.getByRole('complementary', { name: 'Trip #69' });
  await expect(details).toContainText('51 min');
  await details.getByRole('button', { name: 'Close trip details' }).click();
  await openDashboard(page);
  await expect(page.getByText('Page 3 of 3')).toBeVisible();
  expect(await rows.innerText()).toBe(originalRows);
  expect(refreshes).toBe(0);
});

test('explicit dates use a separate query and preserve the visible date and station filters', async ({ page }) => {
  await attach(page);
  await send(page, 'Show trips from Union in April');
  await expect(page.getByText(/Updated filters/)).toBeVisible();
  await openDashboard(page);
  const matching = page.getByTestId('metric-matching-trips');
  const before = await matching.innerText();
  await send(page, 'How many trips went from Market to Union in June?');
  await expect(page.getByText(/Using a separate query.*2026-06-01 through 2026-06-30/)).toBeVisible();
  await expect(page.getByText(/14 trips matched/)).toBeVisible();
  await openDashboard(page);
  await expect(matching).toHaveText(before);
  await expect(page.getByRole('button', { name: 'Remove From Union filter' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Remove 2026-04-01 to 2026-04-30 filter/ })).toBeVisible();
});

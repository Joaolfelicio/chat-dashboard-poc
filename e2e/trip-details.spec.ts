import { expect, test } from '@playwright/test';
import { attach, openChat, openDashboard, send } from './flows';

test('opens identical trip details from a row and the assistant pill', async ({ page }) => {
  await attach(page);
  await send(page, 'Show weekend rides from downtown stations in June then sort by duration descending');
  await expect(page.getByText(/Updated duration sort/)).toBeVisible();
  await openDashboard(page);
  const opener = page.getByRole('button', { name: 'Open details for trip #984', exact: true });
  await opener.click();
  const detail = page.getByRole('complementary', { name: 'Trip #984' });
  await expect(detail.getByRole('heading')).toBeFocused();
  await expect(detail).toContainText('70 min');
  await expect(detail).toContainText('Classic');
  await expect(detail).toContainText('Market');
  await expect(detail).toContainText('Union');
  const rowDetail = await detail.innerText();
  await detail.getByRole('button', { name: 'Close trip details' }).click();
  await expect(opener).toBeFocused();

  await openChat(page);
  await page.getByRole('button', { name: 'Open trip #984', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue('Open trip #984');
  await send(page, 'Open trip #984');
  await expect(detail.getByRole('heading')).toBeFocused();
  expect(await detail.innerText()).toBe(rowDetail);
  await detail.getByRole('button', { name: 'Close trip details' }).click();
  await openDashboard(page);
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('62');
  await expect(page.getByLabel('Duration sort')).toHaveValue('duration_desc');
  await expect(page.getByText('Page 1 of 8')).toBeVisible();
});

test('unknown trips are transactional, and known trips can be outside current rows', async ({ page }) => {
  await attach(page);
  await send(page, 'Search for acme-no-results');
  await expect(page.getByText(/0 matching trips/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open trip #/ })).toHaveCount(0);
  await send(page, 'Open trip #984');
  const detail = page.getByRole('complementary', { name: 'Trip #984' });
  await expect(detail).toBeVisible();
  await detail.getByRole('button', { name: 'Close trip details' }).click();
  await openDashboard(page);
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('0');

  await send(page, 'Clear all filters then open trip #99999');
  await expect(page.getByRole('alert')).toContainText('That trip could not be found');
  await openDashboard(page);
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('0');
  await send(page, 'Open trip #99999 then open trip #984');
  await expect(page.getByRole('alert')).toContainText('That trip could not be found');
  await openDashboard(page);
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('0');
  await expect(page.getByRole('complementary', { name: /Trip #/ })).toHaveCount(0);
});

test('a chat can reopen its last successful trip after closing the drawer', async ({ page }) => {
  await attach(page);
  await send(page, 'Open trip #984');
  const detail = page.getByRole('complementary', { name: 'Trip #984' });
  await expect(detail).toBeVisible();
  await detail.getByRole('button', { name: 'Close trip details' }).click();
  await send(page, 'Open trip #99999');
  await expect(page.getByRole('alert')).toContainText('That trip could not be found');
  await send(page, 'Reopen that trip.');
  await expect(detail).toBeVisible();
  await detail.getByRole('button', { name: 'Close trip details' }).click();

  await page.getByRole('button', { name: 'New chat' }).click();
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Bike-share trips', exact: true }).click();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');
  await send(page, 'Reopen that trip.');
  await expect(page.getByText('Which trip should I reopen? Enter a trip number.')).toBeVisible();
  await expect(detail).toHaveCount(0);
});

test('opens the longest matching trip without moving or sorting the dashboard', async ({ page }) => {
  await attach(page);
  await send(page, 'Show trips from Market on Mondays');
  await expect(page.getByText('Updated filters. 21 matching trips.')).toBeVisible();
  await send(page, 'Go to page 3');
  await expect(page.getByText('Opened page 3.')).toBeVisible();
  await send(page, 'Open the trip with longest duration');
  const detail = page.getByRole('complementary', { name: 'Trip #70' });
  await expect(detail.getByRole('heading')).toBeFocused();
  await expect(detail).toContainText('53 min');
  await detail.getByRole('button', { name: 'Close trip details' }).click();
  await openDashboard(page);
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('21');
  await expect(page.getByLabel('Duration sort')).toHaveValue('fixture');
  await expect(page.getByText('Page 3 of 3')).toBeVisible();
});

test('looks up a trip by route and duration without applying those filters to the view', async ({ page }) => {
  await attach(page);
  await send(page, 'Show trips from Union');
  await expect(page.getByText('Updated filters. 156 matching trips.')).toBeVisible();
  await send(page, 'Go to page 2');
  await expect(page.getByText('Opened page 2.')).toBeVisible();

  await send(page, 'Open the trip from Market to Union that took 19 minutes.');
  const detail = page.getByRole('complementary', { name: 'Trip #729' });
  await expect(detail.getByRole('heading')).toBeFocused();
  await expect(detail).toContainText('19 min');
  await detail.getByRole('button', { name: 'Close trip details' }).click();
  await openDashboard(page);
  await expect(page.getByRole('button', { name: 'Remove From Union filter' })).toBeVisible();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('156');
  await expect(page.getByText('Page 2 of 20')).toBeVisible();

  await send(page, 'Open the trip from Market to Union that took 7 minutes.');
  await expect(page.getByText(/Multiple trips match/)).toBeVisible();
  await expect(page.getByRole('complementary', { name: /Trip #/ })).toHaveCount(0);
});

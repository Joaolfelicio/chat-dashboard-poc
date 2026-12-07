import { expect, test, type Page } from '@playwright/test';
import { attach, openDashboard, send } from './flows';

const route = '/api/dashboard';
const tableRows = (page: Page) => page.getByRole('table').locator('tbody tr');
const tripIds = (page: Page) => page.getByRole('table').getByRole('button', { name: /^Open details for trip/ }).allTextContents();

async function jump(page: Page, number: number) {
  const result = page.waitForResponse(route);
  await page.getByLabel('Page number').fill(String(number));
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  return result;
}

test('numbered and relative pages fetch only rows and preserve the summary', async ({ page }) => {
  await attach(page);
  const summary = page.getByRole('img', { name: /^Weekly trips, line chart/ });
  const summaryName = await summary.getAttribute('aria-label');
  const first = await tripIds(page);
  const last = await jump(page, 125);
  expect(last.request().method()).toBe('QUERY');
  expect(last.request().headers()['dashboard-projection']).toBe('table');
  expect((await last.json()).map((row: {id: number}) => row.id)).toEqual([993, 994, 995, 996]);
  await expect(page.getByText('Page 125 of 125')).toBeVisible();
  expect(await tripIds(page)).toEqual(['#993', '#994', '#995', '#996']);
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');
  expect(await summary.getAttribute('aria-label')).toBe(summaryName);

  await send(page, 'Previous page');
  await openDashboard(page);
  await expect(page.getByText('Page 124 of 125')).toBeVisible();
  await expect(tableRows(page)).toHaveCount(8);
  const second = await jump(page, 2);
  expect(second.request().headers()['dashboard-projection']).toBe('table');
  await expect(page.getByText('Page 2 of 125')).toBeVisible();
  expect((await tripIds(page)).filter(id => first.includes(id))).toEqual([]);
  await jump(page, 1);
  await expect(page.getByText('Page 1 of 125')).toBeVisible();
  expect(await tripIds(page)).toEqual(first);
  await expect(page.getByRole('button', { name: 'Previous', exact: true })).toBeDisabled();
});

test('filter edits refresh the summary while sorting and paging reuse it', async ({ page }) => {
  await attach(page);
  await jump(page, 2);
  await expect(page.getByText('Page 2 of 125')).toBeVisible();

  const changed = page.waitForResponse(route);
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Start date').fill('2026-06-01');
  await page.getByLabel('End date').fill('2026-06-30');
  await page.getByLabel('Departure station').selectOption('market');
  await page.getByLabel('Bike type').selectOption('e-bike');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  const refresh = await changed;
  expect(refresh.request().headers()['dashboard-projection']).toBeUndefined();
  expect(refresh.request().postDataJSON().page).toBe(1);
  const filtered = await refresh.json();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText(String(filtered.metrics.matchingTrips));

  const sorted = page.waitForResponse(route);
  await page.getByLabel('Duration sort').selectOption('duration_asc');
  expect((await sorted).request().headers()['dashboard-projection']).toBe('table');
  await expect(page.getByTestId('metric-matching-trips')).toHaveText(String(filtered.metrics.matchingTrips));
  await page.getByRole('button', { name: 'Remove From Market filter' }).click();
  await expect(page.getByRole('button', { name: 'Remove June filter' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove E-bike filter' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove From Market filter' })).toHaveCount(0);
});

test('a bounded page survives read-only answers, trip details and switching chats', async ({ page }) => {
  await attach(page);
  await send(page, 'Show trips from Market on Mondays');
  await expect(page.getByText(/21 matching trips/)).toBeVisible();
  await openDashboard(page);
  await jump(page, 2);
  await expect(page.getByText('Page 2 of 3')).toBeVisible();
  const saved = await tripIds(page);

  await send(page, 'How many rides are in this view?');
  await expect(page.getByText(/21 trips matched/)).toBeVisible();
  await openDashboard(page);
  const firstTrip = saved[0].slice(1);
  await page.getByRole('button', { name: `Open details for trip #${firstTrip}`, exact: true }).click();
  const details = page.getByRole('complementary', { name: `Trip #${firstTrip}` });
  const firstDetails = await details.innerText();
  await details.getByRole('button', { name: 'Close trip details' }).click();
  await send(page, `Show me the details for trip ${firstTrip}.`);
  await expect(details).toBeVisible();
  expect(await details.innerText()).toBe(firstDetails);
  await details.getByRole('button', { name: 'Close trip details' }).click();

  await page.getByRole('button', { name: 'New chat' }).click();
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Bike-share trips', exact: true }).click();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');
  await send(page, 'How many rides are in this view?');
  await expect(page.getByText(/996 trips matched/)).toBeVisible();
  await page.getByRole('button', { name: 'Chat A', exact: true }).click();
  await openDashboard(page);
  await expect(page.getByText('Page 2 of 3')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Monday filter' })).toBeVisible();
  expect(await tripIds(page)).toEqual(saved);
});

test('an invalid intermediate page aborts a compound request before any view change', async ({ page }) => {
  await attach(page);
  await send(page, 'Go to page 126 then show trips from Market on Mondays');
  await expect(page.getByRole('alert')).toContainText('outside the current results');
  await openDashboard(page);
  await expect(page.getByText('Page 1 of 125')).toBeVisible();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');
  await expect(page.getByRole('button', { name: 'Remove Monday filter' })).toHaveCount(0);
});

test('a failed final page keeps the committed view and retries the same bounded query', async ({ page }) => {
  await attach(page);
  const match = page.getByTestId('metric-matching-trips');
  const initialRows = await tripIds(page);
  await page.route('**/api/dashboard', async intercepted => {
    expect(intercepted.request().headers()['dashboard-projection']).toBe('table');
    expect(intercepted.request().postDataJSON().page).toBe(125);
    await intercepted.fulfill({ status: 503, json: { code: 'unavailable', message: 'Temporary table outage' } });
  }, { times: 1 });
  await jump(page, 125);
  await expect(page.getByRole('alert')).toContainText('Temporary table outage');
  expect(await tripIds(page)).toEqual(initialRows);
  await expect(match).toHaveText('996');

  const retried = page.waitForResponse(route);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  const result = await retried;
  expect(result.request().headers()['dashboard-projection']).toBe('table');
  expect(result.request().postDataJSON().page).toBe(125);
  await expect(page.getByText('Page 125 of 125')).toBeVisible();
  await expect(tableRows(page)).toHaveCount(4);
  await expect(match).toHaveText('996');
});

test('direct day filters and chat counts agree on a paginated view', async ({ page }) => {
  await attach(page);
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Day type').selectOption('weekday');
  await page.getByLabel('Day of week', { exact: true }).selectOption('wednesday');
  const response = page.waitForResponse(route);
  await page.getByRole('button', { name: 'Apply filters' }).click();
  const filtered = await (await response).json();
  const total: number = filtered.metrics.matchingTrips;
  await expect(page.getByTestId('metric-matching-trips')).toHaveText(String(total));
  const result = await jump(page, 2);
  expect(result.request().headers()['dashboard-projection']).toBe('table');
  const rows: {serviceDate: string}[] = await result.json();
  expect(rows).toHaveLength(8);
  expect(rows.every(row => new Date(row.serviceDate).getUTCDay() === 3)).toBeTruthy();

  await send(page, 'How many rides are in this view?');
  await expect(page.getByText(new RegExp(`${total} trips matched`))).toBeVisible();
  await openDashboard(page);
  await expect(page.getByText(new RegExp(`^Page 2 of `))).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Wednesday filter' })).toBeVisible();
});

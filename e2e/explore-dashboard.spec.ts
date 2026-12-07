import { expect, test } from '@playwright/test';
import { attach, openChat, openDashboard, send } from './flows';

test('chat and direct filters, paging, chart and feedback share one state', async ({ page }) => {
  await attach(page);
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Start date').fill('2026-06-01');
  await page.getByLabel('End date').fill('2026-06-30');
  await page.getByLabel('Departure station', { exact: true }).selectOption('downtown');
  await page.getByLabel('Day type').selectOption('weekend');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  const matching = page.getByTestId('metric-matching-trips');
  await expect(matching).toHaveText('62');
  const directRows = await page.getByRole('table').locator('tbody').innerText();

  await page.getByRole('button', { name: 'Clear all filters' }).click();
  await expect(matching).toHaveText('996');
  await openChat(page);
  const pill = page.getByRole('button', { name: 'Weekend rides', exact: true });
  await pill.click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue('Show weekend rides from downtown stations in June');
  await send(page, 'Show weekend rides from downtown stations in June, please');
  await expect(page.getByText(/Updated filters/)).toBeVisible();
  await openDashboard(page);
  await expect(matching).toHaveText('62');
  await expect(page.getByRole('table').locator('tbody')).toHaveText(directRows.replace(/\s+/g, ' ').trim(), { useInnerText: true });

  await send(page, 'Sort by duration descending and go to page two');
  await expect(page.getByText(/Updated duration sort/)).toBeVisible();
  await openDashboard(page);
  await expect(page.getByRole('table').locator('tbody tr').first()).toContainText('#698');
  await expect(matching).toHaveText('62');
  await send(page, 'Switch to bars');
  await expect(page.getByText(/Changed the trend/)).toBeVisible();
  await openDashboard(page);
  await expect(page.getByRole('img', { name: /Weekly trips, bar chart/ })).toBeVisible();
  await page.getByRole('button', { name: 'Remove Weekends filter' }).click();
  await expect(matching).toHaveText('186');
  await expect(page.getByText('Page 1 of 24')).toBeVisible();

  await send(page, 'June 1–14 and text Central');
  await expect(page.getByText(/Updated filters/).last()).toBeVisible();
  await openDashboard(page);
  await expect(matching).toHaveText('26');
  const chatRows = await page.getByRole('table').locator('tbody').innerText();
  await page.getByRole('button', { name: 'Clear all filters' }).click();
  await expect(matching).toHaveText('996');
  const filters = page.getByRole('button', { name: 'Filters', exact: true });
  if (await filters.getAttribute('aria-expanded') === 'false') await filters.click();
  await page.getByLabel('Start date').fill('2026-06-01');
  await page.getByLabel('End date').fill('2026-06-14');
  await page.getByLabel('Text match').fill('Central');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(matching).toHaveText('26');
  await expect(page.getByRole('table').locator('tbody')).toHaveText(chatRows.replace(/\s+/g, ' ').trim(), { useInnerText: true });
  await send(page, 'Show me the busiest ones');
  await expect(page.getByText(/What should I rank/)).toBeVisible();
  await openDashboard(page);
  await expect(matching).toHaveText('26');
});

test('invalid and transient requests retain the committed view and can be retried', async ({ page }) => {
  await attach(page);
  await page.getByLabel('Page number').fill('999');
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('outside the current results');
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');

  await page.route('**/api/dashboard', (route) => route.fulfill({
    status: 503, json: { code: 'unavailable', message: 'Please try again' },
  }), { times: 1 });
  await page.getByLabel('Duration sort').selectOption('duration_asc');
  await expect(page.getByRole('alert')).toContainText('Please try again');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByLabel('Duration sort')).toHaveValue('duration_asc');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('chat and dashboard controls share independent departure and arrival filters', async ({ page }) => {
  await attach(page);
  const matching = page.getByTestId('metric-matching-trips');
  const firstRow = page.getByRole('table').locator('tbody tr').first();
  await send(page, 'Show trips that arrived at Union.');
  await openDashboard(page);
  await expect(matching).toHaveText('161');
  await expect(firstRow.getByRole('cell').nth(3)).toHaveText('Union');

  for (const [prompt, count, origin, destination] of [
    ['Show trips from Market to Union.', '32', 'Market', 'Union'],
    ['Show trips from Union to Market.', '28', 'Union', 'Market'],
  ]) {
    await send(page, prompt);
    await openDashboard(page);
    await expect(matching).toHaveText(count);
    await expect(firstRow.getByRole('cell').nth(2)).toHaveText(origin);
    await expect(firstRow.getByRole('cell').nth(3)).toHaveText(destination);
  }

  await page.getByRole('button', { name: 'Remove To Market filter' }).click();
  await expect(matching).toHaveText('156');
  await expect(page.getByRole('button', { name: 'Remove From Union filter' })).toBeVisible();
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByLabel('Departure station')).toHaveValue('union');
  await page.getByLabel('Arrival station').selectOption('market');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(matching).toHaveText('28');

  await send(page, 'Clear the arrival station filter.');
  await openDashboard(page);
  await expect(matching).toHaveText('156');
  await expect(page.getByRole('button', { name: 'Remove From Union filter' })).toBeVisible();
});

test('unresolved arrival requests preserve the dashboard and discard compound changes', async ({ page }) => {
  await attach(page);
  await send(page, 'Show trips departing from Market');
  await expect(page.getByText(/Updated filters/)).toBeVisible();
  await openDashboard(page);
  const activeFilter = page.getByRole('button', { name: 'Remove From Market filter' });
  await expect(activeFilter).toBeVisible();
  const rows = page.getByRole('table').locator('tbody');
  const originalRows = await rows.innerText();
  let dashboardQueries = 0;
  page.on('request', (request) => {
    if (request.method() === 'QUERY' && request.url().endsWith('/api/dashboard')) {
      dashboardQueries++;
    }
  });

  for (const [index, prompt] of [
    'Show trips that arrived at Union or Market.',
    'Sort by duration descending, then show trips from Market to Unknown.',
  ].entries()) {
    await send(page, prompt);
    await expect(page.getByText(/Choose one arrival station/)).toHaveCount(index + 1);
    await openDashboard(page);
    await expect(activeFilter).toBeVisible();
    await expect(page.getByLabel('Duration sort')).toHaveValue('fixture');
    expect(await rows.innerText()).toBe(originalRows);
  }
  expect(dashboardQueries).toBe(0);
});

test('declines negation and unclear qualifiers, and removes only the requested day filter', async ({ page }) => {
  await attach(page);
  await send(page, 'Show weekend rides from downtown stations in June');
  await openDashboard(page);
  const matching = page.getByTestId('metric-matching-trips');
  await expect(matching).toHaveText('62');
  const rows = page.getByRole('table').locator('tbody');
  const originalRows = await rows.innerText();
  const queries: unknown[] = [];
  page.on('request', (request) => {
    if (request.method() === 'QUERY' && request.url().endsWith('/api/dashboard')) {
      queries.push(request.postDataJSON());
    }
  });

  for (const [prompt, feedback] of [
    ['Please don’t clear any filters yet.', /leave the dashboard as it is/],
    ['Show wekday rides from Union.', /Which day filter did you mean/],
  ] as const) {
    await send(page, prompt);
    await expect(page.getByText(feedback)).toBeVisible();
    await openDashboard(page);
    await expect(matching).toHaveText('62');
    expect(await rows.innerText()).toBe(originalRows);
  }
  expect(queries).toHaveLength(0);

  await send(page, 'Keep everything except weekends.');
  await openDashboard(page);
  await expect(matching).toHaveText('186');
  await expect(page.getByRole('button', { name: 'Remove Weekends filter' })).toHaveCount(0);
  expect(queries).toHaveLength(1);
  expect(queries[0]).toMatchObject({
    filters: { dateFrom: '2026-06-01', dateTo: '2026-06-30', station: 'downtown' },
  });
  expect(queries[0]).not.toHaveProperty('filters.dayType');
});

test('natural phrasing preserves the quoted term, sort, and relative page', async ({ page }) => {
  await attach(page);
  const nextQuery = () => page.waitForRequest(
    request => request.method() === 'QUERY' && request.url().endsWith('/api/dashboard'),
  );

  const search = nextQuery();
  await send(page, 'Search for ‘Market’ in the trip table.');
  expect((await search).postDataJSON().filters).toEqual({ text: 'Market' });
  await expect(page.getByText(/Updated filters/)).toBeVisible();

  const sort = nextQuery();
  await send(page, 'Put the longest rides at the top.');
  expect((await sort).postDataJSON()).toMatchObject({
    filters: { text: 'Market' }, sort: 'duration_desc', page: 1,
  });
  await openDashboard(page);
  await expect(page.getByLabel('Duration sort')).toHaveValue('duration_desc');

  await page.getByLabel('Page number').fill('3');
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(page.getByText(/Page 3 of/)).toBeVisible();

  const previous = nextQuery();
  await send(page, 'Back one page and keep everything else.');
  expect((await previous).postDataJSON()).toMatchObject({
    filters: { text: 'Market' }, sort: 'duration_desc', page: 2,
  });
  await openDashboard(page);
  await expect(page.getByText(/Page 2 of/)).toBeVisible();
});

test('a named-day follow-up narrows the current station and can be edited directly', async ({ page }) => {
  await attach(page);
  const matching = page.getByTestId('metric-matching-trips');
  await send(page, 'Show me all trips from market');
  await openDashboard(page);
  await expect(matching).toHaveText('177');

  const nextQuery = page.waitForRequest(request =>
    request.method() === 'QUERY' && request.url().endsWith('/api/dashboard'));
  await send(page, 'And that were on Monday');
  expect((await nextQuery).postDataJSON().filters).toEqual({ station: 'market', dayOfWeek: 'monday' });
  await openDashboard(page);
  await expect(matching).toHaveText('21');
  await expect(page.getByRole('button', { name: 'Remove From Market filter' })).toBeVisible();
  await expect(page.getByText('Page 1 of 3')).toBeVisible();

  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByLabel('Day of week', { exact: true })).toHaveValue('monday');
  await page.getByLabel('Day of week', { exact: true }).selectOption('tuesday');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(matching).toHaveText('24');
  await page.getByRole('button', { name: 'Remove Tuesday filter' }).click();
  await expect(matching).toHaveText('177');
});

test('electric bike narrows the current filters and a station typo preserves the results', async ({ page }) => {
  await attach(page);
  await send(page, 'Show June trips from Union.');
  await expect(page.getByText(/Updated filters/)).toBeVisible();
  await openDashboard(page);
  const nextQuery = page.waitForRequest(request =>
    request.method() === 'QUERY' && request.url().endsWith('/api/dashboard'));
  await send(page, 'electric bike');
  expect((await nextQuery).postDataJSON().filters).toEqual({
    station: 'union', dateFrom: '2026-06-01', dateTo: '2026-06-30', bikeType: 'e-bike',
  });
  await openDashboard(page);
  for (const filter of ['From Union', 'June', 'E-bike']) {
    await expect(page.getByRole('button', { name: `Remove ${filter} filter` })).toBeVisible();
  }
  const matching = page.getByTestId('metric-matching-trips');
  const before = await matching.innerText();
  let dashboardQueries = 0;
  page.on('request', request => {
    if (request.method() === 'QUERY' && request.url().endsWith('/api/dashboard')) {
      dashboardQueries++;
    }
  });
  await send(page, 'Show rides from Makret on Monday.');
  await expect(page.getByText(/Which departure station/)).toBeVisible();
  await openDashboard(page);
  await expect(matching).toHaveText(before);
  await expect(page.getByRole('button', { name: 'Remove From Union filter' })).toBeVisible();
  expect(dashboardQueries).toBe(0);
});

test('response details show the actual classification path and survive reload', async ({ page }) => {
  await attach(page);
  await send(page, 'Show trips from Market');
  const reply = page.locator('.assistant-message').last();
  await expect(reply).toContainText('177 matching trips');
  const details = reply.getByText('Response details', { exact: true });
  await expect(reply.getByText('Rust parser', { exact: true })).toBeHidden();
  await details.click();
  await expect(reply.getByText('Rust parser', { exact: true })).toBeVisible();

  await send(page, 'Only Monday or Friday');
  await expect(reply).toContainText('Which single day of the week');
  await reply.getByText('Response details', { exact: true }).click();
  await expect(reply.getByText('Rust rule', { exact: true })).toBeVisible();
  await expect(page.locator('.user-message details')).toHaveCount(0);

  await page.reload();
  await openChat(page);
  await reply.getByText('Response details', { exact: true }).click();
  await expect(reply.getByText('Rust rule', { exact: true })).toBeVisible();
});

import { expect, test } from '@playwright/test';
import { attach, openChat, openDashboard, send } from '../flows';

test('split view keeps the dashboard scrollable while composing', async ({ page, isMobile }) => {
  test.skip(isMobile, 'The split workspace is a desktop layout.');
  await page.setViewportSize({ width: 1280, height: 740 });
  await attach(page);
  const conversation = page.getByRole('log', { name: 'Conversation' });
  const prompts = ['Show trips from Market', 'Weekends', 'How many rides are in this view?'];
  for (const [index, prompt] of prompts.entries()) {
    await send(page, prompt);
    await expect(conversation.locator('.assistant-message')).toHaveCount(index + 1);
  }

  // A transient visual viewport measurement must not shrink the desktop shell.
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, get: () => 480 });
    viewport.dispatchEvent(new Event('resize'));
  });

  const dashboard = page.getByRole('region', { name: 'Bike-share trips' });
  await expect.poll(() => dashboard.evaluate((pane) => Math.round(pane.getBoundingClientRect().bottom))).toBe(740);
  await dashboard.hover();
  await page.mouse.wheel(0, 950);
  await expect.poll(() => dashboard.evaluate((pane) => pane.scrollTop)).toBeGreaterThan(0);
  const tripTable = dashboard.getByRole('heading', { name: 'Trip table' });
  await expect(tripTable).toBeInViewport();

  const composer = page.getByRole('textbox', { name: 'Message' });
  await composer.fill('With normal bikes');
  await expect(composer).toBeFocused();
  await expect(composer).toBeInViewport();
  await expect(page.getByRole('banner')).toBeInViewport({ ratio: 1 });
  await expect(tripTable).toBeInViewport();
  expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0);
});

test('phone composer stays above a shortened visual viewport', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'This exercises the touch layout.');
  await attach(page);
  await openChat(page);
  const composer = page.getByRole('textbox', { name: 'Message' });
  await composer.focus();
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, get: () => 490 });
    viewport.dispatchEvent(new Event('resize'));
  });
  await expect(composer).toBeFocused();
  const sendButton = page.getByRole('button', { name: 'Send', exact: true });
  await expect.poll(() => sendButton.evaluate((button) => button.getBoundingClientRect().bottom)).toBeLessThanOrEqual(490);
  expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0);
});

test('commits the compound dashboard demo and preserves the view after an ambiguous edit', async ({ page }) => {
  await attach(page);
  await send(page, 'Show weekend rides from downtown stations in June then sort by duration descending then go to page two.');
  await openDashboard(page);
  const matching = page.getByTestId('metric-matching-trips');
  await expect(matching).toHaveText('62');
  await expect(page.getByText('Page 2 of 8')).toBeVisible();
  await expect(page.getByRole('table').locator('tbody tr').first()).toContainText('#698');

  await send(page, 'Switch to bars.');
  await openDashboard(page);
  await expect(page.getByRole('img', { name: /Weekly trips, bar chart/ })).toBeVisible();
  await send(page, 'Keep everything except weekends.');
  await openDashboard(page);
  await expect(matching).toHaveText('186');
  await expect(page.getByText('Page 1 of 24')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove From Downtown stations filter' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove June filter' })).toBeVisible();

  let queries = 0;
  page.on('request', request => { if (request.method() === 'QUERY') queries++; });
  await send(page, 'Sort by duration ascending, then show trips from Market to Unknown.');
  await expect(page.getByText(/Choose one arrival station|Which dashboard change/)).toBeVisible();
  await openDashboard(page);
  await expect(page.getByLabel('Duration sort')).toHaveValue('duration_desc');
  await expect(matching).toHaveText('186');
  expect(queries).toBe(0);
});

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
  const reply = page.locator('.assistant-message').filter({ hasText: '24 matching trips.' });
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

test('answers and opens a ranked result without refreshing or changing the displayed view', async ({ page }) => {
  await attach(page);
  await openDashboard(page);
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Departure station', { exact: true }).selectOption('market');
  await page.getByLabel('Day of week', { exact: true }).selectOption('monday');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('21');
  const next = page.getByRole('button', { name: 'Next', exact: true });
  await next.click();
  await expect(page.getByText('Page 2 of 3')).toBeVisible();
  await next.click();
  await expect(page.getByText('Page 3 of 3')).toBeVisible();
  const rows = page.getByRole('table').locator('tbody');
  const before = await rows.innerText();
  const refreshes: string[] = [];
  page.on('request', request => {
    if (request.method() === 'QUERY') refreshes.push(request.url());
  });

  await send(page, 'How many rides are in this view?');
  await expect(page.getByText(/21 trips matched/)).toBeVisible();
  await send(page, 'What are the three longest trips in this view?');
  await expect(page.getByText(/Trip #69 · 51 min/)).toBeVisible();
  await send(page, 'Open the second one.');
  const details = page.getByRole('complementary', { name: 'Trip #69', exact: true });
  await expect(details).toContainText('51 min');
  await details.getByRole('button', { name: 'Close trip details' }).click();
  await openDashboard(page);
  await expect(page.getByText('Page 3 of 3')).toBeVisible();
  expect(await rows.innerText()).toBe(before);
  expect(refreshes).toEqual([]);
});

test('opens a row and a chat lookup, preserving the filtered page and reopening the last valid trip', async ({ page }) => {
  await attach(page);
  await openDashboard(page);
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Text match').fill('#984');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  const opener = page.getByRole('button', { name: 'Open details for trip #984', exact: true });
  await opener.click();
  const first = page.getByRole('complementary', { name: 'Trip #984', exact: true });
  await expect(first.getByRole('heading')).toBeFocused();
  const rowDetails = await first.innerText();
  await first.getByRole('button', { name: 'Close trip details' }).click();
  await expect(opener).toBeFocused();

  await send(page, 'Open trip #984');
  await expect(first.getByRole('heading')).toBeFocused();
  expect(await first.innerText()).toBe(rowDetails);
  await first.getByRole('button', { name: 'Close trip details' }).click();
  await openDashboard(page);
  await page.getByRole('button', { name: 'Clear all filters', exact: true }).click();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');

  await send(page, 'Show June trips from Union');
  await openDashboard(page);
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('60');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Page 2 of 8')).toBeVisible();

  await send(page, 'Open the trip from Market to Union that took 19 minutes.');
  const route = page.getByRole('complementary', { name: 'Trip #729', exact: true });
  await expect(route.getByRole('heading')).toBeFocused();
  await expect(route).toContainText('19 min');
  await route.getByRole('button', { name: 'Close trip details' }).click();

  await send(page, 'Open trip #99999');
  await expect(page.getByRole('alert')).toContainText('That trip could not be found');
  await send(page, 'Reopen that trip.');
  await expect(route).toBeVisible();
  await route.getByRole('button', { name: 'Close trip details' }).click();
  await openDashboard(page);
  await expect(page.getByRole('button', { name: 'Remove From Union filter' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove June filter' })).toBeVisible();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('60');
  await expect(page.getByText('Page 2 of 8')).toBeVisible();
});

test('stores the successful count scope in this chat and preserves the dashboard', async ({ page }) => {
  await attach(page);
  await send(page, 'Show trips from Market');
  await openDashboard(page);
  const matching = page.getByTestId('metric-matching-trips');
  await expect(matching).toHaveText('177');

  let turns = 0;
  await page.route('**/api/assistant/interpret', async route => {
    const { dashboard } = route.request().postDataJSON();
    expect(dashboard.query.filters.station).toBe('market');
    expect(dashboard.previousCountFilters).toEqual(turns === 0 ? undefined : { station: 'central' });
    turns++;
    await route.fulfill({
      headers: { 'Assistant-Source': 'structured_model' },
      json: turns === 1
        ? { outcome: 'answer', message: 'Count for Central.', countFilters: { station: 'central' } }
        : { outcome: 'answer', message: 'Count for the current view.', countFilters: { station: 'market' } },
    });
  });

  const dataRequests: string[] = [];
  page.on('request', request => {
    if (request.method() === 'QUERY') dataRequests.push(request.url());
  });
  await send(page, 'What if I counted Central departures?');
  await expect(page.getByText('Count for Central.', { exact: true })).toBeVisible();
  const reply = page.locator('.assistant-message').last();
  await reply.getByText('Response details', { exact: true }).click();
  await expect(reply.getByText('Structured model', { exact: true })).toBeVisible();
  await page.reload();
  await send(page, 'Leave my view. How many here again?');
  await expect(page.getByText('Count for the current view.', { exact: true })).toBeVisible();
  await openDashboard(page);
  await expect(matching).toHaveText('177');
  expect(turns).toBe(2);
  expect(dataRequests).toEqual([]);
});

test('shows progress before streamed text and times the dashboard sync separately', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      if (typeof input === 'string' && input === '/api/assistant/interpret') {
        return new Response(new ReadableStream({
          start(controller) {
            const encoder = new TextEncoder();
            const sendEvent = (event: string, data: object) =>
              controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
            sendEvent('phase', { phase: 'interpreting' });
            Object.assign(window, {
              sendAssistantEvent: sendEvent,
              finishAssistantStream: () => {
                Reflect.deleteProperty(window, 'sendAssistantEvent');
                controller.close();
              },
            });
          },
        }), { headers: { 'Content-Type': 'text/event-stream' } });
      }
      return original(input, init);
    };
  });
  await attach(page);
  await openChat(page);
  const assistant = page.locator('.assistant-message');
  const start = async (text: string) => {
    await page.getByRole('textbox', { name: 'Message' }).fill(text);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Interpreting your request' })).toBeVisible();
    await page.waitForFunction(() => Reflect.has(window, 'sendAssistantEvent'));
  };
  const sendEvent = async (event: string, data: object, finish = false) => {
    await page.evaluate(({ event, data, finish }) => {
      const mock = window as unknown as {
        sendAssistantEvent: (event: string, data: object) => void;
        finishAssistantStream: () => void;
      };
      mock.sendAssistantEvent(event, data);
      if (finish) mock.finishAssistantStream();
    }, { event, data, finish });
  };

  await start('Can you find the ride?');
  await expect(assistant).toHaveCount(0);
  await sendEvent('text', { text: 'Which station' });
  await expect(assistant.last()).toContainText('Which station');
  await expect(page.getByText('Interpreting your request…')).toBeHidden();
  await sendEvent('text', { text: ' should I use?' });
  await sendEvent('result', {
    proposal: { outcome: 'clarify', message: 'Which station should I use?' },
    source: 'structured_model', modelMs: 80, usage: { inputTokens: 100, outputTokens: 12 },
  }, true);
  await expect(assistant).toHaveCount(1);
  await assistant.last().getByText('Response details', { exact: true }).click();
  await expect(assistant.last().getByText('100 in · 12 out')).toBeVisible();

  let releaseSync!: () => void;
  const syncing = new Promise<void>(resolve => { releaseSync = resolve; });
  await page.route('**/api/dashboard', async route => {
    await syncing;
    await route.continue();
  });

  await start('Show trips from Market');
  await sendEvent('result', {
    proposal: { outcome: 'actions', actions: [{ kind: 'set_filters', patch: { station: 'market' } }] },
    source: 'structured_model', modelMs: 55,
  }, true);
  try {
    await expect(page.getByRole('status').filter({ hasText: 'Syncing dashboard' })).toBeVisible();
    await expect(assistant).toHaveCount(1);
  } finally {
    releaseSync();
  }
  await expect(assistant).toHaveCount(2);
  await expect(assistant.last()).toContainText('177 matching trips');
  await expect(assistant.last()).toHaveAttribute('data-interpretation-ms', /\d/);
  await expect(assistant.last()).toHaveAttribute('data-sync-ms', /\d/);
  await expect(page.getByText('Syncing dashboard…')).toBeHidden();
});

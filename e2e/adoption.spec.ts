import { expect, test, type Page } from '@playwright/test';
import { attach, openChat, openDashboard, send } from './flows';

const eventsPath = '/api/analytics/interactions';

interface EventBody {
  interactionId: string;
  sessionId: string;
  source: 'ui' | 'chat';
  actionKinds: string[];
  fromSuggestion?: boolean;
}

async function report(page: Page, session: string) {
  const response = await page.request.get(`/api/analytics/report?sessionId=${session}`);
  expect(response.ok()).toBe(true);
  return response.json();
}

async function applyJuneWeekends(page: Page) {
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Start date').fill('2026-06-01');
  await page.getByLabel('End date').fill('2026-06-30');
  await page.getByLabel('Departure station', { exact: true }).selectOption('downtown');
  await page.getByLabel('Day type').selectOption('weekend');
  const recorded = page.waitForResponse(eventsPath);
  await page.getByRole('button', { name: 'Apply filters' }).click();
  expect((await recorded).status()).toBe(204);
}

test('counts equivalent UI and suggestion-based chat actions and deduplicates delivery', async ({ page }) => {
  const sent: EventBody[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith(eventsPath)) sent.push(request.postDataJSON() as EventBody);
  });
  await attach(page);
  expect(sent).toHaveLength(0);
  await applyJuneWeekends(page);
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('62');
  const ui = sent[0];
  expect(ui).toMatchObject({ source: 'ui', actionKinds: ['set_filters'] });
  expect(ui).not.toHaveProperty('fromSuggestion');

  // A new chat starts with the default view and shares the same tab's adoption session.
  await page.getByRole('button', { name: 'New chat' }).click();
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Bike-share trips', exact: true }).click();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');
  await openChat(page);
  await page.getByRole('button', { name: 'Weekend rides', exact: true }).click();
  expect(sent).toHaveLength(1);
  const chatDelivery = page.waitForResponse(eventsPath);
  await send(page, 'Show weekend rides from downtown stations in June, please');
  expect((await chatDelivery).status()).toBe(204);
  const chat = sent[1];
  expect(chat).toMatchObject({ source: 'chat', sessionId: ui.sessionId, fromSuggestion: true, actionKinds: ['set_filters'] });
  expect(chat).not.toHaveProperty('message');
  expect(chat).not.toHaveProperty('filters');
  await expect(page.getByText(/62 matching trips/)).toBeVisible();

  const replay = await page.request.post(eventsPath, { data: chat });
  expect(replay.status()).toBe(204);
  const result = await report(page, ui.sessionId);
  expect(result).toMatchObject({
    totalInteractions: 2, bySource: { ui: 1, chat: 1 },
    bySourceAndAction: { ui: { set_filters: 1 }, chat: { set_filters: 1 } },
    activeSessions: 1, chatSessions: 1, chatInteractionShare: 0.5,
    chatSessionShare: 1, chatFromSuggestion: 1,
  });
});

test('failed changes produce no event, and their first successful retry counts once', async ({ page }) => {
  await attach(page);
  await openChat(page);
  await page.getByRole('button', { name: 'Weekend rides', exact: true }).click();
  const sent: EventBody[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith(eventsPath)) sent.push(request.postDataJSON() as EventBody);
  });
  await page.route('**/api/dashboard', (route) => route.fulfill({
    status: 503, json: { code: 'unavailable', message: 'Please try again' },
  }), { times: 1 });
  await send(page, 'Show weekend rides from downtown stations in June then switch to bars');
  await expect(page.getByRole('alert')).toContainText('Please try again');
  expect(sent).toHaveLength(0);
  const original = await page.evaluate(() => {
    const state = JSON.parse(sessionStorage.getItem('bike-share.workspace.v1')!);
    return state.chats.find((chat: { id: string }) => chat.id === state.activeId).failure.interaction.id;
  });
  const restored = page.waitForResponse(eventsPath);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  expect((await restored).status()).toBe(204);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ interactionId: original, source: 'chat', fromSuggestion: true,
    actionKinds: ['set_filters', 'set_trend_mode'] });
  await openDashboard(page);
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('62');

  await send(page, 'Switch to bars');
  await expect(page.getByText('The dashboard already shows that view.')).toBeVisible();
  const result = await report(page, sent[0].sessionId);
  expect(result.totalInteractions).toBe(1);
});

test('the tab retries telemetry on reconnect and reload without changing the event', async ({ page }) => {
  const seen: EventBody[] = [];
  let fail = true;
  await page.route(`**${eventsPath}`, async (route) => {
    seen.push(route.request().postDataJSON() as EventBody);
    if (fail) await route.fulfill({ status: 503, json: { code: 'unavailable', message: 'Please try again' } });
    else await route.continue();
  });
  await attach(page);
  await page.getByRole('button', { name: 'Bars', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Bars', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => seen.length).toBe(4);
  fail = false;
  const reconnect = page.waitForResponse(eventsPath);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  expect((await reconnect).status()).toBe(204);
  expect(seen).toHaveLength(5);
  expect(seen.every((event) => JSON.stringify(event) === JSON.stringify(seen[0]))).toBe(true);

  fail = true;
  const firstFailure = page.waitForResponse(eventsPath);
  await page.getByRole('button', { name: 'Line', exact: true }).click();
  expect((await firstFailure).status()).toBe(503);
  const second = seen[5];
  fail = false;
  const reload = page.waitForResponse((response) =>
    response.url().endsWith(eventsPath) && response.status() === 204);
  await page.reload();
  await reload;
  expect(seen.at(-1)).toEqual(second);
  await expect(page.getByRole('button', { name: 'Line', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const result = await report(page, seen[0].sessionId);
  expect(result.totalInteractions).toBe(2);
});

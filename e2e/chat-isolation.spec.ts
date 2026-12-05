import { expect, test, type Page } from '@playwright/test';
import { attach, openChat, openDashboard, send } from './flows';

async function holdInterpretation(page: Page) {
  const seen = Promise.withResolvers<void>();
  const hold = Promise.withResolvers<void>();
  await page.route('**/api/assistant/interpret', async (route) => {
    seen.resolve();
    await hold.promise;
    await route.continue().catch(() => {});
  }, { times: 1 });
  return { requested: seen.promise, release: hold.resolve };
}

async function startPrompt(page: Page, text: string) {
  await openChat(page);
  await page.getByRole('textbox', { name: 'Message' }).fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
}

test('late actions stay in the originating chat and cannot steal focus', async ({ page }) => {
  await attach(page);
  const pending = await holdInterpretation(page);
  await startPrompt(page, 'Open trip #984');
  await pending.requested;
  await page.getByRole('button', { name: 'New chat' }).click();
  await expect(page.getByRole('heading', { name: 'Chat B' })).toBeVisible();
  const input = page.getByRole('textbox', { name: 'Message' });
  await input.fill('B has an unsent draft');
  await input.focus();
  const response = page.waitForResponse('/api/trips/984');
  pending.release();
  await response;
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('B has an unsent draft');
  await expect(page.getByRole('complementary', { name: 'Trip #984' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Chat A', exact: true }).click();
  const detail = page.getByRole('complementary', { name: 'Trip #984' });
  await expect(detail).toBeVisible();
  await detail.getByRole('button', { name: 'Close trip details' }).click();
  await openChat(page);
  await expect(page.getByText('Opened trip #984.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Chat B', exact: true }).click();
  await expect(input).toHaveValue('B has an unsent draft');
});

test('a newer committed edit wins against an older response in the same chat', async ({ page }) => {
  await attach(page);
  const pending = await holdInterpretation(page);
  await startPrompt(page, 'Switch to bars');
  await pending.requested;
  await openDashboard(page);
  await page.getByLabel('Duration sort').selectOption('duration_desc');
  await expect(page.getByRole('table').locator('tbody tr').first()).toContainText('#402');
  pending.release();
  await expect(page.getByRole('alert')).toContainText('The dashboard changed');
  await expect(page.getByRole('button', { name: 'Line', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Bars', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Duration sort')).toHaveValue('duration_desc');
});

test('same-tab reload restores the active workspace, draft and interrupted request', async ({ page }) => {
  await attach(page);
  await send(page, 'Show weekend rides from downtown stations in June then sort by duration descending');
  await expect(page.getByText(/Updated duration sort/)).toBeVisible();
  await openDashboard(page);
  await page.getByRole('button', { name: 'Open details for trip #984' }).click();
  await expect(page.getByRole('complementary', { name: 'Trip #984' })).toBeVisible();
  await page.reload();
  const detail = page.getByRole('complementary', { name: 'Trip #984' });
  await expect(detail.getByRole('heading')).toBeFocused();
  await detail.getByRole('button', { name: 'Close trip details' }).click();
  await expect(page.getByRole('heading', { name: 'Trip table' })).toBeFocused();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('62');

  const pending = await holdInterpretation(page);
  await startPrompt(page, 'Go to the next page');
  await pending.requested;
  await page.getByRole('button', { name: 'Switch to bars', exact: true }).click();
  await page.getByRole('textbox', { name: 'Message' }).fill('Switch to bars please');
  await page.reload();
  pending.release();
  await expect(page.getByRole('alert')).toContainText('interrupted');
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue('Switch to bars please');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText('Opened page 2.', { exact: true })).toBeVisible();
  await openDashboard(page);
  await expect(page.getByRole('table').locator('tbody tr').first()).toContainText('#698');
});

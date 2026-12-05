import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { attach, openChat, openDashboard, send } from './flows';

const wide = [
  { name: '14-inch laptop', width: 1280, height: 800 },
  { name: '16-inch laptop', width: 1512, height: 982 },
  { name: 'desktop', width: 1920, height: 1080 },
];

for (const { name, width, height } of wide) {
  test(`${name} keeps the dashboard and chat intact through layout changes`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'Wide viewport coverage runs in desktop Chromium.');
    await page.setViewportSize({ width, height });
    await attach(page);
    await send(page, 'Show weekend rides from downtown stations in June then sort by duration descending');
    await expect(page.getByTestId('metric-matching-trips')).toHaveText('62');
    await page.getByRole('button', { name: 'Expand chat' }).click();
    await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Bike-share trips' })).toBeHidden();
    await page.reload();
    await expect(page.getByRole('region', { name: 'Bike-share trips' })).toBeHidden();
    await page.getByRole('button', { name: 'Split view' }).click();
    await page.getByRole('button', { name: 'Expand dashboard' }).click();
    await expect(page.getByRole('textbox', { name: 'Message' })).toBeHidden();
    await expect(page.getByTestId('metric-matching-trips')).toHaveText('62');
    await page.getByRole('button', { name: 'Open details for trip #984' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Trip #984' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Open details for trip #984' })).toBeFocused();
    await page.getByRole('button', { name: 'Split view' }).click();
    await expect(page.getByText(/Updated filters/)).toBeVisible();
    await expect(page.getByTestId('metric-matching-trips')).toHaveText('62');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('current split or narrow flows have no automatically detected accessibility violations', async ({ page }, testInfo) => {
  await attach(page);
  if (testInfo.project.name === 'webkit') {
    await openChat(page);
    await send(page, 'Show weekend rides from downtown stations in June');
    await expect(page.getByText(/62 matching trips/)).toBeVisible();
    await openDashboard(page);
    await expect(page.getByTestId('metric-matching-trips')).toHaveText('62');
  }
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
});

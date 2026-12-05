import { expect, type Page } from '@playwright/test';

export async function attach(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Bike-share trips', exact: true }).click();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');
}

export async function openChat(page: Page) {
  const back = page.getByRole('button', { name: '← Chat', exact: true });
  if (await back.isVisible()) await back.click();
}

export async function openDashboard(page: Page) {
  const show = page.getByRole('button', { name: 'Show dashboard', exact: true });
  if (await show.isVisible()) await show.click();
}

export async function send(page: Page, text: string) {
  await openChat(page);
  await page.getByRole('textbox', { name: 'Message' }).fill(text);
  const interpreted = page.waitForResponse('/api/assistant/interpret');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await interpreted;
}

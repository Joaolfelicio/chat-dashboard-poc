import { expect, test } from '@playwright/test';

test('Fleet and Bike-share attach to separate chats', async ({ page, isMobile }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Fleet maintenance', exact: true }).click();
  const fleet = page.getByRole('region', { name: 'Fleet maintenance' });
  await expect(fleet.getByRole('heading', { name: 'My priorities' })).toBeVisible();
  await expect(fleet.getByRole('heading', { name: 'All accessible work' })).toBeVisible();
  await expect(fleet.getByText('111 jobs')).toBeVisible();
  await expect(fleet.getByRole('region', { name: 'My priorities' }).getByText(/Confirm the battery shipment/)).toBeVisible();

  await page.getByRole('button', { name: 'New chat' }).click();
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Bike-share trips', exact: true }).click();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');
  await page.getByRole('button', { name: 'Chat A', exact: true }).click();
  await expect(fleet).toBeVisible();

  await page.reload();
  await expect(fleet).toBeVisible();
  if (isMobile) {
    await fleet.getByRole('button', { name: 'Chat' }).click();
    await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
  }
});

test('a maintenance reply can only attach the dashboard to its starting chat', async ({ page }) => {
  let respond = () => {};
  const held = new Promise<void>(resolve => { respond = resolve; });
  await page.route('**/api/dashboard', async route => {
    if (route.request().postDataJSON()?.templateId === 'fleet-maintenance') {
      await held;
    }
    await route.continue();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  const asked = page.waitForRequest(request => request.url().endsWith('/api/dashboard'));
  await page.getByRole('button', { name: 'Fleet maintenance', exact: true }).click();
  await asked;
  await page.getByRole('button', { name: 'New chat' }).click();
  const replied = page.waitForResponse(response => response.url().endsWith('/api/dashboard'));
  respond();
  await replied;
  await expect(page.getByRole('region', { name: 'Fleet maintenance' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Chat A', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Fleet maintenance' })).toBeVisible();
});

test('Fleet puts priorities before the work controls and keeps jobs within the viewport', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Fleet maintenance', exact: true }).click();
  const priorities = page.getByRole('region', { name: 'My priorities' });
  const queue = page.getByRole('region', { name: 'All accessible work' });
  const filters = queue.getByRole('button', { name: 'Filters', exact: true });
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await expect(queue.getByLabel('Filter field')).toBeHidden();
  const priorityBounds = await priorities.boundingBox();
  const queueBounds = await queue.boundingBox();
  expect(priorityBounds!.y).toBeLessThan(queueBounds!.y);

  const job = queue.getByRole('row', { name: /Replace a brake assembly/ });
  await job.scrollIntoViewIfNeeded();
  const bounds = await job.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expect(job.getByText('Morgan Taylor')).toBeVisible();
});

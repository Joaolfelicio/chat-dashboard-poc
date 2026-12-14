import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page, isMobile }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Fleet maintenance', exact: true }).click();
  await expect(page.getByText('111 jobs')).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: 'Chat', exact: true }).click();
});

test('editable Fleet suggestion sends the typed view and keeps a read-only answer in chat', async ({ page, isMobile }) => {
  await page.getByRole('button', { name: 'Waiting on me', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Message' });
  await expect(composer).toHaveValue('What is waiting on me in this view?');
  await composer.fill('whats first up 4 me here?');
  await page.route('**/api/assistant/interpret', async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      templateId: 'fleet-maintenance', message: 'whats first up 4 me here?', dashboard: { page: 1, filters: {} },
    });
    await route.fulfill({ json: { message: 'Bike 42 · Confirm the battery shipment.', answerJobIds: ['job-42'] } });
  }, { times: 1 });
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Bike 42 · Confirm the battery shipment.', { exact: true })).toBeVisible();

  await page.route('**/api/assistant/interpret', async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ previousJobIds: ['job-42'] });
    await route.fulfill({ json: { message: '', detailJobId: 'job-42' } });
  }, { times: 1 });
  await composer.fill('open the one you just said');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const detail = page.getByRole('complementary', { name: 'Bike 42' });
  await expect(detail).toBeVisible();
  await detail.getByRole('button', { name: 'Close job details' }).click();
  if (!isMobile) await expect(composer).toBeVisible();
  await expect(page.getByText('111 jobs')).toBeVisible();
});

test('compound chat edits sync before opening and retry only the detail', async ({ page }) => {
  const query = {
    templateId: 'fleet-maintenance', shopId: 'shop-north', page: 1,
    filters: { assignee: { scope: 'any', personIds: ['person-morgan'] } },
    sort: { field: 'dueDate', direction: 'descending' },
  };
  let release = () => {};
  const hold = new Promise<void>(resolve => { release = resolve; });
  let queries = 0;
  await page.route('**/api/dashboard', async (route) => {
    queries++;
    await hold;
    await route.continue();
  });
  await page.route('**/jobs/job-100', route => route.fulfill({ status: 503, body: 'Unavailable' }), { times: 1 });
  await page.route('**/api/assistant/interpret', (route) => route.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: 'event: phase\ndata: {"phase":"interpreting"}\n\n'
      + `event: result\ndata: ${JSON.stringify({ proposal: { message: '', query, openFirst: true }, source: 'structured_model' })}\n\n`,
  }));
  await page.getByRole('textbox', { name: 'Message' }).fill('morgan lee only, latest due first. open first');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Syncing dashboard…');
  release();
  await expect(page.getByText('100 jobs')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText(/Could not open job details/);
  await page.getByRole('button', { name: 'Retry detail' }).click();
  await expect(page.getByRole('complementary', { name: 'Bike 100' })).toBeVisible();
  expect(queries).toBe(1);
});

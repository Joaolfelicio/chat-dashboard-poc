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
  const events: unknown[] = [];
  await page.route('**/api/analytics/interactions', async (route) => {
    events.push(route.request().postDataJSON());
    await route.fulfill({ status: 204 });
  });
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
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    templateId: 'fleet-maintenance', source: 'chat', actionKinds: ['set_filters', 'set_sort'],
    operations: [
      { kind: 'set_filters', field: 'assignee', mode: 'equals' },
      { kind: 'set_sort', field: 'dueDate', mode: 'descending' },
    ],
  });
  expect(JSON.stringify(events)).not.toContain('person-morgan');
  await page.getByRole('button', { name: 'Close job details' }).click();
  await page.getByRole('button', { name: 'Undo dashboard edit' }).click();
  await expect(page.getByText('111 jobs', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Sort field')).toHaveValue('');
});

test('ambiguous assignee response stays read-only after the dashboard changes', async ({ page, isMobile }) => {
  await page.route('**/api/assistant/interpret', (route) => route.fulfill({
    json: {
      message: 'Which Morgan? Morgan Lee (Repairs), Morgan Taylor (Parts).',
      assigneeQuestion: { shopId: 'shop-north', scope: 'any', personIds: ['person-casey', 'person-morgan', 'person-morgan-parts'] },
    },
  }), { times: 1 });
  const composer = page.getByRole('textbox', { name: 'Message' });
  await composer.fill('Morgan, latest due first');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Which Morgan/)).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: 'Show dashboard', exact: true }).click();
  await expect(page.getByText('111 jobs')).toBeVisible();
  await expect(page.getByLabel('Sort field')).toHaveValue('');
  await page.getByLabel('Sort field').selectOption('dueDate');
  await expect(page.getByLabel('Sort field')).toHaveValue('dueDate');
  if (isMobile) await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await page.route('**/api/assistant/interpret', async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ recentMessages: [], dashboard: { sort: { field: 'dueDate' } } });
    expect(route.request().postDataJSON()).not.toHaveProperty('assigneeQuestion');
    await route.fulfill({ json: { message: 'Which assignee should I filter by?' } });
  }, { times: 1 });
  await composer.fill('that one');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Which assignee should I filter by?')).toBeVisible();
});

test('Fleet carries an authorized assignee question to the next chat turn', async ({ page, isMobile }) => {
  const assigneeQuestion = { shopId: 'shop-north', scope: 'any', personIds: ['person-casey', 'person-morgan', 'person-morgan-parts'] };
  const message = page.getByRole('textbox', { name: 'Message' });
  await page.route('**/api/assistant/interpret', route => route.fulfill({
    json: { message: 'Which person? 2. Morgan Lee (Repairs)', assigneeQuestion },
  }), { times: 1 });
  await message.fill('show things assigned to Morgan');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Which person/)).toBeVisible();

  await page.route('**/api/assistant/interpret', async (route) => {
    expect(route.request().postDataJSON().assigneeQuestion).toEqual(assigneeQuestion);
    await route.fulfill({
      json: { message: '', query: {
        templateId: 'fleet-maintenance', shopId: 'shop-north', page: 1,
        filters: { assignee: { scope: 'any', personIds: ['person-morgan'] } },
      } },
    });
  }, { times: 1 });
  await message.fill('the repairs one');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/100 matching jobs/)).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: 'Show dashboard', exact: true }).click();
  await expect(page.getByText('100 jobs', { exact: true })).toBeVisible();
});

test('a read-only parts answer can become a reversible edit', async ({ page, isMobile }) => {
  if (isMobile) await page.getByRole('button', { name: 'Show dashboard', exact: true }).click();
  await page.getByLabel('Sort field').selectOption('dueDate');
  await page.getByRole('navigation', { name: 'Maintenance pages' }).getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Page 2 of 12')).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: 'Chat', exact: true }).click();
  const question = page.getByRole('textbox', { name: 'Message' });
  const send = page.getByRole('button', { name: 'Send', exact: true });
  const reference = 'a'.repeat(64);
  const query = {
    templateId: 'fleet-maintenance', shopId: 'shop-north', page: 1,
    filters: { partsBlocker: { operator: 'equals', value: 'yes' } },
    sort: { field: 'dueDate', direction: 'ascending' },
  };
  await page.route('**/api/assistant/interpret', route => route.fulfill({
    json: { message: 'One job is blocked by an unfulfilled parts order.', partsAnswer: reference, answerJobIds: ['job-40'] },
  }), { times: 1 });
  await question.fill('Which jobs are blocked by parts orders?');
  await send.click();
  await expect(page.getByText('One job is blocked by an unfulfilled parts order.')).toBeVisible();

  await page.route('**/api/assistant/interpret', async (route) => {
    const payload = route.request().postDataJSON();
    expect(payload.dashboard).toMatchObject({ filters: {}, page: 2, sort: { field: 'dueDate' } });
    expect(payload.previousPartsAnswer).toEqual(reference);
    await route.fulfill({ json: { message: 'Showing jobs blocked by parts orders.', query } });
  }, { times: 1 });
  await question.fill('Show only those');
  await send.click();
  await expect(page.getByText(/1 matching jobs/)).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: 'Show dashboard', exact: true }).click();
  await expect(page.getByText('1 jobs', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: /Bike 40.*Replace a brake assembly/ }).click();
  const details = page.getByRole('complementary', { name: 'Bike 40' });
  await expect(details.getByText('Waiting on Brake assembly. The job is overdue.')).toBeVisible();
  await details.getByRole('button', { name: 'Close job details' }).click();
  await page.getByRole('button', { name: 'Undo dashboard edit' }).click();
  await expect(page.getByText('111 jobs', { exact: true })).toBeVisible();
  await expect(page.getByText('Page 2 of 12')).toBeVisible();
  await expect(page.getByLabel('Sort field')).toHaveValue('dueDate');
  await expect(page.getByRole('button', { name: 'Undo dashboard edit' })).toHaveCount(0);
});

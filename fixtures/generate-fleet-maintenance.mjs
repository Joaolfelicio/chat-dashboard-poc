import { readFile, writeFile } from 'node:fs/promises';

const out = new URL('./fleet-maintenance-v1.json', import.meta.url);
const step = (id, title, workState, extras = {}) => ({ id, title, workState, required: true, prerequisiteIds: [], ...extras });
const part = (id, title, extras = {}) => ({ id, title, orderState: 'inProgress', required: true, priority: 'normal', ...extras });
const job = (number, title, extras = {}) => ({
  id: `job-${number}`, shopId: 'shop-north', bikeId: `Bike ${number}`, title,
  completionState: 'open', checklistSteps: [], partsOrders: [], ...extras,
});

const fixture = {
  asOf: '2026-06-18',
  shops: [
    { id: 'shop-north', displayName: 'North shop', timeZone: 'America/Chicago' },
    { id: 'shop-south', displayName: 'South shop', timeZone: 'America/Chicago' },
  ],
  people: [
    { id: 'person-alex', displayName: 'Alex Rivera', teamLabel: 'Repairs' },
    { id: 'person-morgan', displayName: 'Morgan Lee', teamLabel: 'Repairs' },
    { id: 'person-morgan-parts', displayName: 'Morgan Taylor', teamLabel: 'Parts' },
    { id: 'person-casey', displayName: 'Casey Morgan', teamLabel: 'Dispatch' },
    { id: 'person-other-morgan', displayName: 'Morgan Lee', teamLabel: 'South shop' },
  ],
  viewers: [
    { personId: 'person-alex', allowedShopIds: ['shop-north'], visibleJobIdsByShop: {} },
    { personId: 'person-morgan', allowedShopIds: ['shop-north', 'shop-south'], visibleJobIdsByShop: {} },
    { personId: 'person-casey', allowedShopIds: ['shop-north'], visibleJobIdsByShop: { 'shop-north': ['job-41', 'job-42', 'job-43'] } },
  ],
  jobs: [
    job(40, 'Replace a brake assembly', {
      ownerId: 'person-morgan-parts', dueDate: '2026-06-17',
      checklistSteps: [step('brake-test', 'Run brake test', 'pending', { prerequisiteIds: ['brake-part'] })],
      partsOrders: [part('brake-part', 'Brake assembly', { assigneeId: 'person-morgan-parts' })],
    }),
    job(41, 'Complete wheel inspection', { ownerId: 'person-casey', dueDate: '2026-06-17' }),
    job(42, 'Return an electric bike to service', {
      ownerId: 'person-morgan-parts', dueDate: '2026-06-19',
      checklistSteps: [
        step('inspection', 'Inspect the frame', 'inProgress', { assigneeId: 'person-alex', dueDate: '2026-06-19' }),
        step('safety', 'Run the final safety test', 'pending', { prerequisiteIds: ['battery', 'inspection'] }),
      ],
      partsOrders: [part('battery', 'Confirm the battery shipment', { assigneeId: 'person-alex', dueDate: '2026-06-20', priority: 'high' })],
    }),
    job(43, 'Calibrate gears', { ownerId: 'person-alex', dueDate: '2026-06-20' }),
    ...Array.from({ length: 6 }, (_, index) => job(index + 44, 'Inspect a bike before its next service', {
      dueDate: '2026-06-25',
    })),
    ...Array.from({ length: 100 }, (_, index) => job(index + 100, `Standard service ${index + 1}`, {
      ownerId: 'person-morgan', dueDate: '2026-06-29',
    })),
    job(240, 'Refit the kickstand', { completionState: 'complete' }),
    job(300, 'Inspect the South shop fleet', { shopId: 'shop-south', ownerId: 'person-other-morgan' }),
  ],
};
const serialized = JSON.stringify(fixture, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (await readFile(out, 'utf8') !== serialized) {
    throw new Error('Fleet maintenance fixture differs from its generator.');
  }
} else {
  await writeFile(out, serialized);
}

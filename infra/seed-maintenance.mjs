import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';

const endpoint = new URL(process.env.COSMOS_ENDPOINT ?? '');
const database = process.env.COSMOS_DATABASE;
if (endpoint.protocol !== 'https:' || !endpoint.hostname.endsWith('.documents.azure.com')
  || endpoint.username || endpoint.password || endpoint.port || endpoint.pathname !== '/'
  || endpoint.search || endpoint.hash || !database) {
  throw new Error('Configure the Cosmos database and HTTPS endpoint.');
}

const fixtureBytes = await readFile(new URL('../fixtures/fleet-maintenance-v1.json', import.meta.url));
const fixture = JSON.parse(fixtureBytes);
const datasetId = 'fleet-maintenance-v1';
const documents = `/dbs/${encodeURIComponent(database)}/colls/maintenance/docs`;
const token = execFileSync('az', ['account', 'get-access-token', '--resource', 'https://cosmos.azure.com/',
  '--query', 'accessToken', '-o', 'tsv'], { encoding: 'utf8' }).trim();

async function send(method, shop, id, body) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const reply = await fetch(new URL(id ? `${documents}/${encodeURIComponent(id)}` : documents, endpoint), {
      method, redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: {
        'Authorization': encodeURIComponent(`type=aad&ver=1.0&sig=${token}`),
        'x-ms-version': '2018-12-31',
        'x-ms-date': new Date().toUTCString(),
        'x-ms-documentdb-partitionkey': JSON.stringify([shop]),
        ...(body && { 'content-type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    if (reply.status !== 429 || attempt === 5) return reply;
    const delay = Math.min(2000, Math.max(100, Number(reply.headers.get('x-ms-retry-after-ms')) || 100 * (2 ** attempt)));
    await reply.body?.cancel();
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  throw new Error('Cosmos maintenance seed exhausted its retry budget.');
}

const expectedByShop = Object.fromEntries(fixture.shops.map(shop => [shop.id, 0]));
const people = new Map(fixture.people.map(person => [person.id, person.displayName]));
for (const job of fixture.jobs) {
  const expected = {
    ...job, datasetId,
    ownerDisplayName: people.get(job.ownerId) ?? null,
    checklistSteps: job.checklistSteps.map(step => ({ ...step, assigneeDisplayName: people.get(step.assigneeId) ?? null })),
    partsOrders: job.partsOrders.map(order => ({ ...order, assigneeDisplayName: people.get(order.assigneeId) ?? null })),
  };
  const create = await send('POST', job.shopId, null, expected);
  await create.body?.cancel();
  if (create.status !== 201 && create.status !== 409) throw new Error(`Cosmos seed returned HTTP ${create.status}.`);
  const read = await send('GET', job.shopId, job.id);
  if (!read.ok) throw new Error(`Cosmos seed verification returned HTTP ${read.status}.`);
  const actual = await read.json();
  const fields = Object.fromEntries(Object.entries(actual).filter(([key]) => !key.startsWith('_')));
  if (!isDeepStrictEqual(expected, fields)) throw new Error('The existing Fleet seed does not match the immutable fixture.');
  expectedByShop[job.shopId]++;
}

process.stdout.write(JSON.stringify({
  datasetId, verified: fixture.jobs.length, byShop: expectedByShop,
  sha256: createHash('sha256').update(fixtureBytes).digest('hex'),
}) + '\n');

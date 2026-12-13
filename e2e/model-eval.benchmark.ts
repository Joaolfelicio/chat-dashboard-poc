import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test, type Page } from '@playwright/test';
import { attach, send } from './flows';

const warmupCount = 2;
const measuredCount = 20;
const scenarios = [
  { id: 'filter', prompt: 'Show weekend rides from downtown stations in June', verify: 'count' },
  { id: 'sort-page', prompt: 'Show weekend rides from downtown stations in June then sort by duration descending then go to page two', verify: 'row' },
  { id: 'chart', prompt: 'Switch to bars', verify: 'chart' },
  { id: 'trip', prompt: 'Open trip #984', verify: 'trip' },
] as const;

async function evaluate(page: Page, scenario: typeof scenarios[number], verifySource: boolean) {
  await page.goto('/');
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: 'Dashboards', exact: true }).click();
  await page.getByRole('button', { name: 'Bike-share trips', exact: true }).click();
  await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');

  await page.getByRole('textbox', { name: 'Message' }).fill(scenario.prompt);
  await page.evaluate((criterion) => {
    const send = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Send');
    if (!send) throw new Error('Send button missing');
    const committed = () => {
      switch (criterion) {
        case 'count': return document.querySelector('[data-testid="metric-matching-trips"]')?.textContent === '62';
        case 'row': return document.querySelector('tbody tr')?.textContent?.startsWith('#698');
        case 'chart': return document.querySelector('canvas')?.getAttribute('aria-label')?.includes('bar chart');
        case 'trip': return document.getElementById('trip-detail-heading')?.textContent === 'Trip #984';
      }
      return false;
    };
    send.addEventListener('click', () => {
      performance.mark('eval-send');
      const observer = new MutationObserver(() => {
        if (committed()) {
          performance.mark('eval-commit');
          observer.disconnect();
        }
      });
      observer.observe(document.querySelector('main')!, {
        childList: true, subtree: true, attributes: true, characterData: true,
      });
    }, { capture: true, once: true });
  }, scenario.verify);
  let interpretedPlan: unknown;
  if (verifySource) {
    const response = page.waitForResponse('**/api/assistant/interpret');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    const interpreted = await response;
    const payload = await interpreted.text().catch(() => '');
    const result = payload.split('\n\n').find(part => part.startsWith('event: result\n') || part.startsWith('event: error\n'));
    interpretedPlan = result?.split('\n').find(line => line.startsWith('data: '))?.slice(6) ?? payload;
    if (interpreted.status() !== 200 || await interpreted.headerValue('Assistant-Source') !== 'structured_model') {
      throw new Error(`Interpretation HTTP ${interpreted.status()}: ${JSON.stringify(interpretedPlan)}`);
    }
  } else {
    await page.getByRole('button', { name: 'Send', exact: true }).click();
  }
  try {
    await page.waitForFunction(() => performance.getEntriesByName('eval-commit').length > 0, undefined, { timeout: 12_000 });
  } catch (error) {
    if (verifySource) throw new Error(`Expected dashboard update did not render: ${JSON.stringify(interpretedPlan)}`);
    throw error;
  }
  return page.evaluate(() => {
    const start = performance.getEntriesByName('eval-send')[0].startTime;
    const end = performance.getEntriesByName('eval-commit')[0].startTime;
    const requests = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter((request) => request.startTime >= start && request.responseEnd <= end);
    const interpretation = requests.find((request) => request.name.endsWith('/api/assistant/interpret'));
    const reads = requests.filter((request) => /\/api\/(dashboard|trips\/\d+)$/.test(request.name));
    if (!interpretation) throw new Error('Interpretation resource timing unavailable');
    const reply = Array.from(document.querySelectorAll<HTMLElement>('.assistant-message')).at(-1);
    const model = reply?.dataset.modelMs ?? interpretation.serverTiming.find(({ name }) => name === 'model')?.duration;
    if (model === undefined) throw new Error('Model timing missing');
    const last = Math.max(interpretation.responseEnd, ...reads.map((request) => request.responseEnd));
    return {
      sendToCommitMs: end - start,
      modelMs: Number(model),
      ...(reply?.dataset.interpretationMs !== undefined && { interpretationMs: Number(reply.dataset.interpretationMs) }),
      ...(reply?.dataset.syncMs !== undefined && { syncMs: Number(reply.dataset.syncMs) }),
      ...(reply?.dataset.firstFeedbackMs !== undefined && { firstFeedbackMs: Number(reply.dataset.firstFeedbackMs) }),
      ...(reply?.dataset.firstTextMs !== undefined && { firstTextMs: Number(reply.dataset.firstTextMs) }),
      dataFetchMs: reads.length ? Math.max(...reads.map(({ responseEnd }) => responseEnd))
        - Math.min(...reads.map(({ startTime }) => startTime)) : 0,
      renderingMs: end - last,
    };
  });
}

type Measurement = Awaited<ReturnType<typeof evaluate>>;
type Sample = { caseId: string; timings: Measurement } | { caseId: string; failure: true; reason: string };

function percentile(samples: number[], probability: number) {
  const sorted = [...samples].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * probability) - 1] ?? null;
}

test('measure the fixed browser Send-to-commit protocol', async ({ page, browser }, info) => {
  const provider = process.env.EVAL_BROWSER_PROVIDER;
  if (!provider || !['decision', 'structured', 'stub'].includes(provider)) throw new Error('Set EVAL_BROWSER_PROVIDER');
  const network = process.env.EVAL_BROWSER_NETWORK;
  if (!network) throw new Error('Set EVAL_BROWSER_NETWORK to the network description used for both candidates');
  const hosted = process.env.EVAL_BROWSER_MODE === 'pilot';
  if (hosted && provider === 'stub') throw new Error('Hosted evidence requires a live provider');
  const requestGapMs = provider === 'structured' ? 20_000 : provider === 'decision' ? 5_000 : 0;
  if (hosted) {
    const origin = new URL(process.env.EVAL_BROWSER_URL!).origin;
    const session = await page.context().newCDPSession(page);
    session.on('Fetch.requestPaused', async ({ requestId, request }) => {
      if (new URL(request.url).origin !== origin) {
        await session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
        return;
      }
      const headers = Object.entries(request.headers)
        .filter(([name]) => name.toLowerCase() !== 'authorization')
        .map(([name, value]) => ({ name, value: String(value) }));
      // Chromium applies these headers to this hop only.
      headers.push({ name: 'Authorization', value: `Bearer ${process.env.EVAL_BROWSER_BEARER_TOKEN}` });
      await session.send('Fetch.continueRequest', { requestId, headers });
    });
    await session.send('Fetch.enable', { patterns: [{ urlPattern: `${origin}/*` }] });
  }

  async function sample(scenario: typeof scenarios[number]): Promise<Sample> {
    try {
      return { caseId: scenario.id, timings: await evaluate(page, scenario, provider === 'structured') };
    } catch (error) {
      return {
        caseId: scenario.id, failure: true,
        reason: error instanceof Error ? error.message.split('\n')[0] : 'Browser check failed',
      };
    }
  }

  const cold = await sample(scenarios[0]);
  const warmups: Sample[] = [];
  for (let i = 0; i < warmupCount; i++) {
    if (requestGapMs) await delay(requestGapMs);
    warmups.push(await sample(scenarios[i]));
  }
  const warm: Sample[] = [];
  for (let i = 0; i < measuredCount; i++) {
    if (requestGapMs) await delay(requestGapMs);
    warm.push(await sample(scenarios[i % scenarios.length]));
  }
  const successful = warm.flatMap((entry) => 'timings' in entry ? [entry.timings] : []);
  const summary = Object.fromEntries(
    (['sendToCommitMs','modelMs','dataFetchMs','renderingMs','interpretationMs','syncMs','firstFeedbackMs','firstTextMs'] as const).map((metric) => {
      const samples = successful.flatMap((timing) => timing[metric] === undefined ? [] : [timing[metric]]);
      return [metric,{ p50: percentile(samples,0.50), p95: percentile(samples,0.95) }];
    }));
  const complete = 'timings' in cold && warmups.every((entry) => 'timings' in entry)
    && successful.length === measuredCount;
  const p95 = summary.sendToCommitMs.p95;
  const report = {
    provider, network, browser: `Chromium ${browser.version()}`,
    coldProtocol: hosted
      ? 'First measured prompt in a fresh CI browser context on the staged Azure revision. Infrastructure coldness is unknown.'
      : 'First prompt after starting a fresh loopback server and browser. Provider infrastructure coldness is unknown.',
    ...(hosted && {
      targetUrl: new URL(process.env.EVAL_BROWSER_URL!).origin,
      pilotRelease: {
        stageRunId: process.env.EVAL_PILOT_STAGE_RUN_ID,
        stageRunAttempt: process.env.EVAL_PILOT_STAGE_ATTEMPT,
        revision: process.env.EVAL_PILOT_REVISION,
      },
    }),
    requestGapMs, cold, warmups, warm, summary,
    timingGate: complete && p95 !== null && p95 <= 4000,
    meetsTarget: complete && p95 !== null && p95 <= 2500,
  };
  const structuredChecks: string[] = [];
  let structuredFailure: string | undefined;
  if (hosted && provider === 'structured' && complete) {
    try {
      await delay(requestGapMs);
      await page.evaluate(() => sessionStorage.clear());
      await attach(page);
      let dashboardReads = 0;
      page.on('request', request => {
        if (request.method() === 'QUERY') dashboardReads++;
      });
      const structuredTurn = async (prompt: string) => {
        const response = page.waitForResponse('**/api/assistant/interpret');
        await send(page, prompt);
        const interpreted = await response;
        expect(interpreted.status()).toBe(200);
        expect(await interpreted.headerValue('Assistant-Source')).toBe('structured_model');
      };
      await structuredTurn('What are the three longest trips in this view? Just give me the list.');
      await expect(page.getByText(/2\. Trip #670/)).toBeVisible();
      structuredChecks.push('rank');

      await delay(requestGapMs);
      await structuredTurn('Open the second one from that list.');
      const rankedTrip = page.getByRole('complementary', { name: 'Trip #670', exact: true });
      await expect(rankedTrip).toBeVisible();
      await rankedTrip.getByRole('button', { name: 'Close trip details' }).click();
      structuredChecks.push('ranked-trip');

      await delay(requestGapMs);
      await structuredTurn('Did more trips start at Market or Union?');
      await expect(page.getByText(/Market had 177 trips/)).toBeVisible();
      await expect(page.getByText(/Union had 156 trips/)).toBeVisible();
      structuredChecks.push('comparison');

      await delay(requestGapMs);
      await structuredTurn('Open the shortest e-bike ride from Market to Union in June 2026.');
      await expect(page.getByRole('complementary', { name: 'Trip #762', exact: true })).toBeVisible();
      await expect(page.getByTestId('metric-matching-trips')).toHaveText('996');
      expect(dashboardReads).toBe(0);
      structuredChecks.push('scoped-lookup');
    } catch (error) {
      structuredFailure = error instanceof Error ? error.message.split('\n')[0] : 'Structured workflow failed';
    }
  }
  const path = process.env.EVAL_BROWSER_REPORT ?? info.outputPath('browser-timing.json');
  writeFileSync(path, JSON.stringify({
    ...report,
    ...(hosted && provider === 'structured' && { structuredChecks, structuredFailure }),
  },null,2)+'\n');
  await info.attach('browser-timing', { path, contentType: 'application/json' });
  expect(complete).toBe(true);
  if (hosted && provider === 'structured') {
    expect(structuredChecks, structuredFailure).toEqual(['rank', 'ranked-trip', 'comparison', 'scoped-lookup']);
  }
  if (hosted) {
    const statuses = await page.evaluate(async () => {
      const report = await fetch('/api/analytics/report');
      const write = await fetch('/api/analytics/interactions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      return [report.status, write.status];
    });
    expect(statuses).toEqual([403, 403]);
  }
});

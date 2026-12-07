import { readFile } from 'node:fs/promises';
import { setTimeout as pace } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

const mode = process.argv[2] ?? 'stub';
if (!['stub', 'decision'].includes(mode)) throw new Error('Choose stub or decision.');
const fixture = JSON.parse(await readFile(new URL('../../fixtures/evals/dotnet-decision-v1.json', import.meta.url)));
const cases = [];

for (const entry of fixture.cases) {
  if (mode === 'decision' && cases.length > 0 && entry.source === 'decision') await pace(5_000);
  const response = await fetch('http://127.0.0.1:18102/api/assistant/interpret', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(entry.request),
    signal: AbortSignal.timeout(12_000),
  });
  const actual = await response.json();
  const source = response.headers.get('assistant-source');
  const expectedSource = mode === 'stub' ? 'dotnet_parser' : entry.source;
  const { messageIncludes, ...expected } = entry.expected;
  const { message, ...result } = actual;
  const passed = response.ok && source === expectedSource && isDeepStrictEqual(result, expected) &&
    (!messageIncludes || message?.includes(messageIncludes));
  const milliseconds = response.headers.get('server-timing')?.match(/^model;dur=(\d+(?:\.\d+)?)$/)?.[1];
  cases.push({
    id: entry.id, critical: entry.critical, passed, source, expectedSource,
    status: response.status, output: actual,
    ...(milliseconds && { interpretationMs: Number(milliseconds) }),
    ...(['input', 'output'].every(kind => response.headers.has(`assistant-${kind}-tokens`)) && {
      usage: {
        inputTokens: Number(response.headers.get('assistant-input-tokens')),
        outputTokens: Number(response.headers.get('assistant-output-tokens')),
      },
    }),
  });
}

const passed = cases.filter(entry => entry.passed).length;
const critical = cases.filter(entry => entry.critical);
const criticalPassed = critical.filter(entry => entry.passed).length;
const gate = passed / cases.length >= 0.9 && criticalPassed === critical.length;
const timings = cases.filter(entry => entry.source === 'decision' && Number.isFinite(entry.interpretationMs))
  .map(entry => entry.interpretationMs).sort((a, b) => a - b);
console.log(JSON.stringify({
  fixture: fixture.version, mode, passed, total: cases.length, criticalPassed, criticalTotal: critical.length, gate,
  decisionCallsObserved: timings.length,
  p50DecisionMs: timings.length ? timings[Math.ceil(timings.length / 2) - 1] : null,
  cases,
}, null, 2));
if (!gate) process.exitCode = 1;

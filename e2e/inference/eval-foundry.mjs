export function client(prefix, path, sharedPrefix = prefix) {
  const config = name => process.env[`${prefix}_${name}`];
  const shared = name => process.env[`${sharedPrefix}_${name}`];
  const endpoint = new URL(shared('ENDPOINT'));
  const deployment = config('DEPLOYMENT');
  const token = shared('ENTRA_TOKEN');
  if (!token || !deployment || endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.port || endpoint.pathname !== '/' || endpoint.search || endpoint.hash ||
      !['.services.ai.azure.com', '.cognitiveservices.azure.com', '.openai.azure.com']
        .some(suffix => endpoint.hostname.endsWith(suffix))) {
    throw new Error('Use a scoped Foundry configuration.');
  }
  const inputPrice = Number(config('INPUT_USD_PER_MILLION'));
  const outputPrice = Number(config('OUTPUT_USD_PER_MILLION'));
  const url = new URL(path, endpoint);
  return async build => {
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(build(deployment)),
    });
    if (!response.ok) {
      throw new Error(`provider_http_${response.status}`);
    }
    const payload = await response.json();
    const { input_tokens: inputTokens, output_tokens: outputTokens } = payload.usage ?? {};
    const estimatedUsd = inputPrice > 0 && outputPrice > 0 && Number.isInteger(inputTokens) && Number.isInteger(outputTokens)
      ? (inputTokens * inputPrice + outputTokens * outputPrice) / 1_000_000 : null;
    return { payload, usage: { inputTokens, outputTokens, estimatedUsd } };
  };
}

export async function measure(run) {
  const started = performance.now();
  try {
    return { ...await run(), elapsedMs: performance.now() - started };
  } catch (error) {
    const failure = error.message === 'invalid_model_output' || error.message.startsWith('provider_http_')
      ? error.message : error instanceof SyntaxError ? 'invalid_model_output' : 'provider_transport';
    return { failure, elapsedMs: performance.now() - started };
  }
}

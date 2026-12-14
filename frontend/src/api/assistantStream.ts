import type { Interpretation, AssistantSource } from './contracts';

export interface AssistantUsage {
  inputTokens: number;
  outputTokens: number;
}

interface CompletedInterpretation<T> {
  proposal: T;
  source?: AssistantSource;
  modelMs?: number;
  usage?: AssistantUsage;
}

export type StreamProgress = { phase: 'interpreting' } | { text: string };

export class AssistantStreamError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function readAssistantStream<T = Interpretation>(
  body: ReadableStream<Uint8Array> | null,
  onProgress: (progress: StreamProgress) => void,
): Promise<CompletedInterpretation<T>> {
  if (!body) throw new Error('Missing assistant response body.');
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: CompletedInterpretation<T> | undefined;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      buffer = buffer.replaceAll('\r\n', '\n');
      let end: number;
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const lines = buffer.slice(0, end).split('\n');
        buffer = buffer.slice(end + 2);
        const name = lines.find(line => line.startsWith('event:'))?.slice(6).trim();
        const payload = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        if (!name || !payload) continue;
        if (result) throw new Error('Unexpected event after the assistant result.');
        const data = JSON.parse(payload);
        switch (name) {
          case 'phase':
            if (data.phase === 'interpreting') onProgress({ phase: 'interpreting' });
            break;
          case 'text':
            if (typeof data.text === 'string') onProgress({ text: data.text });
            break;
          case 'error':
            throw new AssistantStreamError(data.status, data.code, data.message);
          case 'result':
            if (!data.proposal) throw new Error('Missing assistant result.');
            result = {
              proposal: data.proposal,
              source: data.source,
              modelMs: Number.isFinite(data.modelMs) ? data.modelMs : undefined,
              usage: data.usage ?? undefined,
            };
            break;
        }
      }
      if (done) break;
      if (buffer.length > 128_000) throw new Error('The assistant event exceeded the response limit.');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (!result) throw new Error('The assistant response ended before the result.');
  return result;
}

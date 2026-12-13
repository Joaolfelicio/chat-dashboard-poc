import { describe, expect, it } from 'vitest';
import { readAssistantStream } from './assistantStream';

const encoder = new TextEncoder();
const event = (name: string, data: object) => `event: ${name}\r\ndata: ${JSON.stringify(data)}\r\n\r\n`;
const response = { proposal: { outcome: 'clarify', message: 'Which café?' }, source: 'structured_model', modelMs: 75 };

function chunks(text: string) {
  const bytes = encoder.encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
}

describe('assistant event stream', () => {
  it('yields text before the result, including UTF-8 and split event boundaries', async () => {
    const progress: unknown[] = [];
    const result = await readAssistantStream(chunks(
      event('phase', { phase: 'interpreting' })
      + event('text', { text: 'Which ' })
      + event('text', { text: 'café?' })
      + event('result', response),
    ), item => progress.push(item));
    expect(progress).toEqual([{ phase: 'interpreting' }, { text: 'Which ' }, { text: 'café?' }]);
    expect(result).toMatchObject(response);
  });

  it('reports a streamed failure without applying a partial reply', async () => {
    const progress: unknown[] = [];
    await expect(readAssistantStream(chunks(
      event('text', { text: 'Which ' }) + event('error', { status: 503, code: 'provider_rate_limited', message: 'Try again.' }),
    ), item => progress.push(item))).rejects.toMatchObject({ status: 503, code: 'provider_rate_limited' });
    expect(progress).toEqual([{ text: 'Which ' }]);
  });

  it('rejects a stream without a final proposal', async () => {
    await expect(readAssistantStream(chunks(event('text', { text: 'Which ' })), () => {}))
      .rejects.toThrow('ended before the result');
  });
});

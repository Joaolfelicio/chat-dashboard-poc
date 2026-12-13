import {
  AssistantRuntimeProvider, ThreadPrimitive, useAuiState, useExternalStoreRuntime, type AppendMessage,
} from '@assistant-ui/react';
import type { ReactNode } from 'react';
import { isAssistantSource } from '../api/contracts';
import type { Message, ReplyTiming } from './session';

const sourceLabels = {
  rust_rule: ['Rust rule', 'The app handled this with a local rule.'],
  rust_parser: ['Rust parser', 'The local test parser interpreted the request.'],
  dotnet_parser: ['C# parser', 'The local test parser interpreted the request.'],
  decision: ['Microsoft Decision', 'Rust built the allowed choices. Decision selected how to handle the request.'],
  structured_model: ['Structured model', 'The model returned a typed interpretation for the app to check.'],
} as const;

function elapsed(ms: number) {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;
}

function ReplyTimingDetails({ timing }: { timing: ReplyTiming }) {
  return <dl className="reply-timing">
    <div><dt>Interpreting</dt><dd>{elapsed(timing.interpretationMs)}</dd></div>
    {timing.syncMs !== undefined && <div><dt>Dashboard sync</dt><dd>{elapsed(timing.syncMs)}</dd></div>}
    {timing.firstFeedbackMs !== undefined && <div><dt>First server feedback</dt><dd>{elapsed(timing.firstFeedbackMs)}</dd></div>}
    {timing.usage && <div><dt>Model tokens</dt><dd>{timing.usage.inputTokens.toLocaleString()} in · {timing.usage.outputTokens.toLocaleString()} out</dd></div>}
  </dl>;
}

function MessageBubble() {
  const message = useAuiState((state) => state.message);
  const text = message.content.flatMap((part) => part.type === 'text' ? [part.text] : []).join('');
  const source = message.metadata.custom.assistantSource;
  const timing = message.metadata.custom.replyTiming as ReplyTiming | undefined;
  if (message.role === 'assistant' && !text.trim()) return null;
  return <article className={`message ${message.role}-message`}
    data-model-ms={timing?.modelMs} data-interpretation-ms={timing?.interpretationMs}
    data-sync-ms={timing?.syncMs} data-first-feedback-ms={timing?.firstFeedbackMs} data-first-text-ms={timing?.firstTextMs}>
    <strong>{message.role === 'user' ? 'You' : 'Assistant'}</strong><p>{text}</p>
    {message.role === 'assistant' && (isAssistantSource(source) || timing) && <details className="response-details">
      <summary>Response details</summary>
      {isAssistantSource(source) && <p><strong>{sourceLabels[source][0]}</strong> · {sourceLabels[source][1]}</p>}
      {timing && <ReplyTimingDetails timing={timing} />}
    </details>}
  </article>;
}

export function AssistantRuntime({ messages, pending, onSend, children }: {
  messages: Message[];
  pending: boolean;
  onSend: (text: string) => Promise<void>;
  children: ReactNode;
}) {
  const runtime = useExternalStoreRuntime({
    messages,
    isRunning: pending,
    convertMessage: (message) => ({
      id: message.id,
      role: message.role,
      content: [{ type: 'text' as const, text: message.text }],
      metadata: { custom: { assistantSource: message.assistantSource, replyTiming: message.replyTiming } },
    }),
    onNew: async (message: AppendMessage) => {
      const text = message.content.flatMap((part) => part.type === 'text' ? [part.text] : []).join('');
      if (text.trim()) await onSend(text);
    },
  });
  return <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>;
}

export function Transcript() {
  return <ThreadPrimitive.Root className="thread">
    <ThreadPrimitive.Viewport className="transcript" role="log" aria-label="Conversation">
      <ThreadPrimitive.Messages components={{ UserMessage: MessageBubble, AssistantMessage: MessageBubble }} />
    </ThreadPrimitive.Viewport>
  </ThreadPrimitive.Root>;
}

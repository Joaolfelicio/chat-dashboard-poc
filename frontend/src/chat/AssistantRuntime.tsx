import {
  AssistantRuntimeProvider, ThreadPrimitive, useAuiState, useExternalStoreRuntime, type AppendMessage,
} from '@assistant-ui/react';
import type { ReactNode } from 'react';
import { isAssistantSource } from '../api/contracts';
import type { Message } from './session';

const sourceLabels = {
  rust_rule: ['Rust rule', 'The app handled this with a local rule.'],
  rust_parser: ['Rust parser', 'The local test parser interpreted the request.'],
  dotnet_parser: ['C# parser', 'The local test parser interpreted the request.'],
  decision: ['Microsoft Decision', 'Rust built the allowed choices. Decision selected how to handle the request.'],
  structured_model: ['Structured model', 'The model returned a typed interpretation for the app to check.'],
} as const;

function MessageBubble() {
  const message = useAuiState((state) => state.message);
  const text = message.content.flatMap((part) => part.type === 'text' ? [part.text] : []).join('');
  const source = message.metadata.custom.assistantSource;
  return <article className={`message ${message.role}-message`}>
    <strong>{message.role === 'user' ? 'You' : 'Assistant'}</strong><p>{text}</p>
    {message.role === 'assistant' && isAssistantSource(source) && <details className="response-details">
      <summary>Response details</summary>
      <p><strong>{sourceLabels[source][0]}</strong> · {sourceLabels[source][1]}</p>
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
      metadata: { custom: { assistantSource: message.assistantSource } },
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

import {
  AssistantRuntimeProvider, ThreadPrimitive, useAuiState, useExternalStoreRuntime, type AppendMessage,
} from '@assistant-ui/react';
import type { ReactNode } from 'react';
import type { Message } from './session';

function MessageBubble() {
  const message = useAuiState((state) => state.message);
  const text = message.content.flatMap((part) => part.type === 'text' ? [part.text] : []).join('');
  return <article className={`message ${message.role}-message`}>
    <strong>{message.role === 'user' ? 'You' : 'Assistant'}</strong><p>{text}</p>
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

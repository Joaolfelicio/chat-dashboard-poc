import type { ChatSession } from './session';

export function ChatList({ chats, activeId, switchChat }: {
  chats: ChatSession[]; activeId: string; switchChat: (id: string) => void;
}) {
  return <nav aria-label="Chats">
    {chats.map((chat) => <button key={chat.id} type="button"
      aria-current={chat.id === activeId ? 'page' : undefined}
      onClick={() => switchChat(chat.id)}>{chat.title}</button>)}
  </nav>;
}

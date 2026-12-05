import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { createAdoptionQueue } from './analytics/adoption';
import { Workspace } from './chat/Workspace';
import './workspace.css';

function App() {
  const queue = useRef<ReturnType<typeof createAdoptionQueue>>(null);
  useEffect(() => {
    const current = createAdoptionQueue(sessionStorage);
    queue.current = current;
    current.resume();
    window.addEventListener('online', current.resume);
    return () => {
      window.removeEventListener('online', current.resume);
      current.dispose();
      queue.current = null;
    };
  }, []);
  return <Workspace onCommit={(notice) => queue.current?.enqueue(notice)} />;
}

createRoot(document.getElementById('root')!).render(<App />);

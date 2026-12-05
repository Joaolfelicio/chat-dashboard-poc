import { createRoot } from 'react-dom/client';
import { Workspace } from './chat/Workspace';
import './workspace.css';

createRoot(document.getElementById('root')!).render(<Workspace />);

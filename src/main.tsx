import { createRoot } from 'react-dom/client';
import { startAutosave } from './state/files';
import { App } from './ui/App';
import './ui/app.css';

void startAutosave().finally(() => createRoot(document.getElementById('root')!).render(<App />));

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { initAppUpdateChecker } from './lib/appUpdate';
import { initDiagnostics } from './lib/diagnostics';

initDiagnostics();
initAppUpdateChecker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

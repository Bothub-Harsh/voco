import React from 'react';
import ReactDOM from 'react-dom/client';
import './fonts.css';
import { initTheme } from './services/theme';
import { initStyle } from './services/style';
import App from './App';
import './index.css';

// Synchronously apply persisted theme & style tokens before first React render
initTheme();
initStyle();

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

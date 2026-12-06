import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/noto-sans-devanagari/400.css';
import '@fontsource/noto-sans-devanagari/500.css';
import '@fontsource/noto-sans-devanagari/600.css';
import '@fontsource/noto-sans-devanagari/700.css';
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

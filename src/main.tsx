import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { SessionModeProvider } from './context/SessionModeContext.tsx';
import { TradingSettingsProvider } from './hooks/useTradingSettings.tsx';
import { installApiFetchPacer } from './utils/apiFetchPacer.ts';
import './index.css';

installApiFetchPacer();

createRoot(document.getElementById('root')!).render(
  <TradingSettingsProvider>
    <SessionModeProvider>
      <App />
    </SessionModeProvider>
  </TradingSettingsProvider>
);

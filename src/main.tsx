import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { SessionModeProvider } from './context/SessionModeContext.tsx';
import { TradingSettingsProvider } from './hooks/useTradingSettings.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <TradingSettingsProvider>
    <SessionModeProvider>
      <App />
    </SessionModeProvider>
  </TradingSettingsProvider>
);

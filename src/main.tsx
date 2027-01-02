import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// WebApp Common GUI 공유 파일(tokens · shell · theme-icon · map): 표준 원본을 고치지 않고 그대로 복사해 둔다(manifest.json의 hash로 확인).
// 이 앱의 값은 그다음 app-tokens.css · base.css · *.module.css에서 덮는다
import './styles/tokens.css';
import './styles/shell.css';
import './styles/theme-icon.css';
import './styles/map.css';
import './styles/app-tokens.css';
import './styles/ios.css';
import './styles/base.css';
import App from './App';
import { AppLoginPage } from './components/AppLoginPage';
import { startLang } from './i18n';
import { appLoginNonce } from './services/appLogin';

const loginNonce = appLoginNonce();

void startLang().then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {loginNonce ? <AppLoginPage nonce={loginNonce} /> : <App />}
  </StrictMode>,
));

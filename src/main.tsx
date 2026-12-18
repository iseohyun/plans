import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/base.css';
// WebApp Common GUI 공유 파일(theme-icon): 홈페이지 저장소의 원본을 고치지 않고 그대로 복사해 둔다
import './styles/theme-icon.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

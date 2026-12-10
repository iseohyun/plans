// 앱 설치(홈 화면에 추가)용 최소 서비스 워커. 아무것도 저장(캐시)하지 않고 늘 네트워크로 간다.
// 캐시를 두지 않으므로 배포하면 바로 새 버전이 보인다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

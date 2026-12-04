# plans 프로젝트 아키텍처 규칙

## 기술 구성
- React 18 + Vite 5 + TypeScript. 지도는 SVG 행정구역 보기와 Leaflet + OpenStreetMap.
- 데이터는 Firebase(iseohyun 프로젝트) Firestore `plans/{uid}/trips/{tripId}`. 로그인은 Google.
- 배포는 GitHub Pages(GitHub Actions, `.github/workflows/deploy.yml`). 도메인은 `public/CNAME`.

## CSS 스타일링 정책 (2026-12-04 결정)
- **컴포넌트별 모듈형 CSS(CSS Modules)**. 컴포넌트마다 `이름.module.css`를 둔다.
- 전역은 두 파일만: `src/styles/tokens.css`(Common GUI 토큰 + 앱 강조색), `src/styles/base.css`(초기화·글꼴·스크롤바·아이콘).
- 컴포넌트는 색 값을 직접 쓰지 않고 역할 토큰(`--bg`, `--fg`, `--accent` …)만 쓴다.

## 버전 관리와 캐시 버스팅 (2026-12-04 도입)
- `src/version.ts` 한 파일에서 두 값을 관리한다.
  - `SEMVER`: 정식 시맨틱 버전. **사용자가 승인할 때만** 올린다.
  - `BUILD_TAG`: `YYYYMMDDvN`. 코드를 고쳐 빌드할 때마다 AI가 자동으로 올린다(같은 날이면 N+1, 날이 바뀌면 v1).
- `vite.config.ts`가 `BUILD_TAG`를 번들 파일 이름에 넣는다.

## 개인정보
- 일정·위치 데이터는 저장소와 공개 페이지에 넣지 않는다. 예시 데이터도 넣지 않는다.
- Firebase 웹 설정값(apiKey 등)은 공개되는 값이라 코드에 둔다. 서비스 계정 키·비밀 키는 절대 넣지 않는다.
- 데이터 보호는 Firestore 보안 규칙이 맡는다. 규칙 조각은 `firestore/plans.rules`, 실제 배포는 iseohyun 프로젝트의 `firestore.rules`에 합쳐서 한다.
- 로그인 전에는 Firestore를 읽지 않는다(`useTrips`는 uid가 있을 때만 구독).

## 화면
- WebApp Common GUI를 따른다. 기록은 `.agents/rules/common-gui.md`.
- 사이드바는 오른쪽에 둔다(레일 + 패널을 좌우로 뒤집음). 패널은 「위치로 보기」(국내 › 서울, 국외)와 「날짜로 보기」(2026, 2027).
- 주소: `#화면/보기` (예: `#map/seoul`, `#history/2026`).

# plans 프로젝트 아키텍처 규칙

## 기술 구성
- React 18 + Vite 5 + TypeScript. 지도는 SVG 행정구역 보기와 Leaflet + OpenStreetMap.
  - 행정구역 보기(`RegionMap`)도 거리 지도처럼 휠 · 두 손가락 · 두 번 누르기 · ＋/− 버튼으로 확대하고 끌어서 옮긴다(viewBox를 바꿈, 최대 12배. 일본이 들어간 넓은 지도는 화면 폭이 경도 약 0.7도가 될 때까지). 4px 넘게 끌면 구역 고르기로 보지 않는다. 선(non-scaling-stroke)과 이름 크기는 배율로 나눠 화면에서 같게 둔다. 경계 파일이 바뀌면 전체 보기로 돌아간다.
- 데이터는 Firebase(iseohyun 프로젝트) Firestore `plans/{uid}/plans/{planId}`. 로그인은 Google.
- 주소 → 좌표는 OpenStreetMap의 공개 Nominatim 서버(`src/services/geocode.ts`). 좌표 → 시도 · 서울 자치구(일본은 도도부현)는 앱 안의 경계 자료로 정한다(`src/services/regionLookup.ts`).
- 경계 자료(`public/geo`): 국내 시도 · 서울 자치구, 일본 도도부현(`japan-prefs-geo.json`) · 시정촌(`japan-munis/NN.json`).
  - 일본 자료는 국토수치정보 행정구역 데이터(N03, 2026-01-01, 일본 국토교통성, CC BY 4.0)의 간략화 가공본을 `node scripts/japan-geo.mjs <가공본 폴더>`로 옮긴 것이다. 독도가 들어 있으면 멈추고, 다른 구역 안에 박힌 조각(飛び地)은 바깥 구역의 구멍으로 뚫는다.
  - 일본 경계를 그린 화면에는 출처 `JAPAN_GEO_CREDIT`(services/geo.ts)를 적는다(이용 규약: 출처와 가공했음을 함께). 일본 코드는 jp를 붙여(jp40 · jp40133) 국내 코드(11 · 11010)와 섞이지 않게 한다.
  - 일본 한자(数 · 内 · 区 …)는 맑은 고딕에 없고 한국어 Windows 기본 상태에는 일본어 글꼴도 없다. `--font-body` 끝에 일본어 글꼴을 두고, 웹 글꼴 Noto Sans JP는 일본 일정 · 가져온 플랜이 있을 때만 붙인다(`services/fonts.ts`).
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

## 데이터 모델
- 플랜 하나 = 문서 하나: `{ title, entries: [일정…], stays?: [숙박 예약…], actual?, source?, createdAt, updatedAt }`.
- 일정 = `{ id, name, date(YYYY-MM-DD), time?(HH:MM), end?(HH:MM), memo?, place?, area?, address?, lat?, lng?, scope?, regionCode?, sigunguCode?, country?, src? }`.
  - `end` · `memo`는 일정 상자에서 고친다(교통편은 `transport.arriveTime` · `transport.memo`를 쓴다). 상자는 이 두 칸을 늘 보내므로(빈 칸은 undefined) 비우면 지워진다.
- 다른 곳에서 복사해 온 플랜(사용자 결정, 2026-12-18): `source`(`PlanSource`: host · planId · code · title · status · version · changedAt · importedAt · seen[])와 일정 · 숙박의 `src`(`ItemSrc`: 원본 번호 · 원본 지문 r · 가져온 값 지문 h · 고를 값 pend · 빠짐 gone).
  - 읽기 주소(토큰이 든 URL)는 비밀 값이라 플랜 문서에 두지 않고 `plans/{uid}/sources/{planId}`(`SourceDoc`: url · checkedAt · reach · log[]) 문서에만 둔다. 저장소 · 콘솔 · 화면에 주소를 남기지 않는다. 기기 사본(IndexedDB)에는 다른 플랜 자료처럼 남고 로그아웃 때 지운다.
  - 원본 → plans 칸 맞춤은 `services/feedMap.ts`, 합치는 규칙은 `services/feedMerge.ts`(순수 함수), 저장은 `planStore.ts`의 `createPlanFromFeed` · `applyFeed` · `decideSourced` · `detachSource`(트랜잭션). 화면 차례는 `services/feedSync.ts`.
  - 「내가 고침」은 원본이 채우는 칸(feedMap.ts의 ENTRY_KEYS · TRANSPORT_KEYS · STAY_KEYS)의 지문이 가져올 때와 다른 것이다. 그래서 가져올 때 상자와 같은 모양으로 다듬는다(앞뒤 빈칸 · 좌표 6자리 · 교통편 이름 `transportTitle` · 경유 `{place}`). 상자 저장 모양을 바꾸면 `node scripts/feed-test.mjs`로 왕복 시험을 돌린다(자료 `scripts/feed-cases.json`, 지어낸 플랜만).
  - 원본 응답이 null이면(주소 끊김 · 배정 빠짐 · 원본 플랜 지움) 「원본에 닿지 않음」으로 적고 일정은 그대로 둔다.
  - `transport`(선택)가 있으면 교통편(비행기 · 기차 · 버스) 일정이다(사용자 결정, 2026-12-10). 새 최상위 필드를 만들지 않고 일정 배열에 넣어 보안 규칙을 다시 배포하지 않아도 되고, 출발 날짜 · 시각(date · time) 순서로 타임라인에 놓인다. name은 저장할 때 요약(「KTX 101 서울 → 부산」, `transportTitle`)으로 만든다. `Transport` = `{ kind, carrier?, number?, from?, to?, arriveDate?, arriveTime?, terminal?, passengers?, seats?: [{ from?, car?, seat? }…], ticketNo?, site?, price?, currency?, paidAt?, receipt?, memo? }`. 좌석은 첫 칸이 출발부터, 다음 칸은 「어디부터 몇 호차 몇 번」으로 바뀐 좌석.
  - 영수증 사진(`transport.receipt`)은 Firebase Storage를 쓰지 않고 줄인 JPEG data URL로 일정 안에 넣는다(`services/image.ts`: 긴 변 1280px부터, 220KB 아래). 문서 하나가 1MB까지라 저장 전에 900KB를 넘으면 막는다(`planStore.ts`의 checkDocSize). 사진이 많아지면 Storage(버킷 · 규칙 배포 필요)로 옮긴다.
  - `area`(지역명, 선택)는 타임라인에 세로로 적는 이름(예: 종로, 서현). 비우면 `areaOf`(planFocus.ts)가 정한다: 국외는 나라(일본은 도도부현의 한국어 이름: 후쿠오카), 서울은 자치구(종로), 그 밖은 주소의 동 · 읍 · 면(서현1동 → 서현) → 구 → 시 · 군 → 시도. 「경기」처럼 넓은 이름은 쓰지 않는다(사용자 결정, 2026-12-10).
  - `place`(장소 이름)는 사람이 보기 좋은 이름(예: 광화문역), `address`는 지도에서 찾을 주소(예: 서울특별시 종로구 세종대로 172). 한 칸에 섞어 적지 않는다. 화면에는 「이름(장소 이름)」으로 보인다.
  - `scope` · `regionCode` · `sigunguCode`는 저장할 때 정한다. 사용자가 고르지 않는다(`src/services/regionLookup.ts`). 차례는
    ① 검색 결과의 나라 코드(kr이 아니면 국외, jp면 일본 경계로 도도부현까지) → ② 검색 결과의 행정구역 이름(「제주특별자치도」, 「용산구」 …) →
    ③ 경계 자료에 없는 먼 섬 표(독도 · 가거도 · 거문도 · 추자도) → ④ 경계 자료(점이 든 구역, 바닷가는 가장 가까운 구역.
    나라 코드 없이 가장 가까운 경계에서 약 25km 넘게 떨어지면 국내가 아니다 → 일본 경계 안(또는 25km 안)이면 일본, 아니면 국외).
  - 일본 일정은 scope 국외 · regionCode `jp40`(도도부현) · country 「일본」. 시정촌은 저장하지 않고 플랜 지도가 경계로 정한다. 일본 자료 전에 저장한 국외 일정(지역 코드 없음)은 상자에서 다시 저장할 때 다시 정한다.
  - 지역 판정을 고치면 `node scripts/region-test.mjs`(public/geo의 실제 경계 파일로, 공개된 장소 좌표만)를 돌린다.
  - 일정을 고칠 때 핀을 옮기지 않으면 저장해 둔 지역을 그대로 쓴다. 핀을 옮기면 행정구역 이름(②)은 버리고 다시 정한다
    (검색 자리에서 조금 옮긴 것이면 나라 코드 ①은 그대로 쓴다).
  - 지역 코드는 통계청 옛 17개 시도 경계를 따른다. 2026-07-01 출범한 전남광주통합특별시도 광주(24) · 전남(36)으로 나눠 본다.
  - 위치 없이도 저장할 수 있다. 위치가 없는 일정은 「전체」와 해마다의 보기에만 들어간다.
- 숙박 예약 = `Stay`(src/types/plan.ts): `{ id, name, address?, addressEn?, checkIn, checkInFrom?, checkInTo?, checkOut, checkOutBy?, price?, currency?, vatIncluded?, payment?('prepaid'|'onsite'), site?(예약 사이트), bookingNo?, pin?, guestName?, guestNameEn?, email?, phone?, room?, breakfast?, cancelPolicy? }`. 예약자 연락처 · 예약번호 · PIN은 이 문서(본인 · 관리자만)에만 둔다. 저장소 · 페이지에 예시로도 실제 값을 쓰지 않는다. 보안 규칙은 숙박 100개까지(2026-12-08 배포).
- 일정 · 숙박 배열은 트랜잭션으로 최신 값을 읽어 고친 뒤 쓴다(`src/services/planStore.ts`). 화면은 이 파일의 함수만 부른다.
- 보안 규칙의 필드 목록(`firestore/plans.rules`)과 이 모델을 함께 고친다.

## 주소 검색(Nominatim) 이용 규칙
운영자가 이용 규칙(https://operations.osmfoundation.org/policies/nominatim/)을 알고 쓰기로 정했다(2026-12-04). 코드는 아래를 지킨다.
- 앱 전체에서 1초에 1건까지: 요청을 한 줄로 세우고 1.1초 이상 띄운다.
- 자동완성 금지: 글자를 칠 때 부르지 않는다. 「찾기」 버튼이나 Enter로만 부른다.
- 같은 검색을 되풀이하지 않는다: 접속 동안 결과를 기억하고, 고른 좌표는 일정에 저장한다.
- 출처 표시: 검색 결과 옆에 「검색: Nominatim · © OpenStreetMap 기여자」, 지도에 「© OpenStreetMap 기여자」.
- 개인정보를 보내지 않는다: 화면에서 집 주소 같은 곳은 검색하지 말고 지도에서 직접 찍도록 안내한다. 지도에서 찍은 좌표로 주소를 되묻지(역지오코딩) 않는다.
- 서버를 바꿔 달라는 요청을 받으면 `geocode.ts`의 ENDPOINT만 바꿔 다시 배포한다.
- 카카오 · Google 지오코딩은 응답 좌표의 저장을 막거나 기간을 제한하므로, 좌표를 저장하는 이 앱에는 쓰지 않는다.

## 개인정보
- 일정·위치 데이터는 저장소와 공개 페이지에 넣지 않는다. 예시 데이터도 넣지 않는다.
- Firebase 웹 설정값(apiKey 등)은 공개되는 값이라 코드에 둔다. 서비스 계정 키·비밀 키는 절대 넣지 않는다.
- 데이터 보호는 Firestore 보안 규칙이 맡는다. 규칙 조각은 `firestore/plans.rules`, 실제 배포는 iseohyun 프로젝트의 `firestore.rules`에 합쳐서 한다.
- 로그인 전에는 Firestore를 읽지 않는다(`usePlans`는 uid가 있을 때만 구독).

## 화면
- 화면 · 동작 설계는 **`docs/design-spec.md`(표준설계서)** 한 곳에 지금 유효한 것만 둔다. 사용자가 화면을 새로 정하면 그 문서를 고치고 「결정 기록」에 날짜를 적는다. 이 파일에는 구현 규칙만.
- WebApp Common GUI를 따른다. 기록은 `.agents/rules/common-gui.md`.
- 서랍 · 판(`BottomSheet` · `StayView` · `TransportView` · `MoveSheet` · `QuickSettings`)은 `document.body`에 portal로 그린다. 본문(`main`)이 `isolation: isolate`라 그 안에 그리면 헤더가 막 위로 올라온다.
- 타임라인은 줄마다 top을 계산해 absolute로 놓는다(`PlanTimeline`). 줄을 더하면 높이 상수(ENTRY_H · MOVE_H · MENU_H …)와 행 목록을 함께 고친다. 펼친 상자 높이는 ResizeObserver로 잰다.
- 설정은 `services/settings.ts` 한 곳: localStorage(`plans_settings_v1`), `SettingsContext`로 읽고, 보기 값은 `applyLook`이 CSS 변수(--text-scale · --font-body · --accent · --lane · --lane-opacity · --memo-opacity · --memo-scale)로 건다. 새 설정은 DEFAULTS · loadSettings 검사 · 설계서 표를 함께 고친다.
- 거리 지도 바탕은 `--map-bg`(테마와 상관없이 한 값). 기본 지도(`createBaseMap`)는 fadeAnimation 끔 · keepBuffer 4 · updateWhenZooming 끔. 가까운 곳은 panTo, 먼 곳만 flyTo. 지도는 `disposeMap`(leafletBase)으로 치운다(이동 중에 치우면 Leaflet 1.9 타이머 오류).
- 지도가 다시 맞추는 조건은 점 id 묶음이 바뀔 때뿐(pointsKey). 점 하나만 옮겨졌으면 그 점으로 flyTo.
- 판 겹침(`services/layers.ts`의 `useLayer`): 서랍 · 설정 판 · 메뉴 서랍은 열 때 판으로 초점을 옮기고 닫으면 돌려준다. Esc는 맨 위 판 하나만 닫는다. 새 판도 이 훅을 쓴다.
- 링크로 여는 사용자 주소(예약 화면 `bookingUrl` 등)는 `safeUrl`(constants/platforms.ts)로 http · https만 받는다. 저장할 때와 그릴 때 모두.
- 저장: `saveEntry`는 상자가 보내지 않은 칸(`move` · `moveAfter` · `meal`)을 트랜잭션 안의 최신 값으로 지킨다. 일정 · 숙박 저장 모두 문서 크기(900KB)와 배열 한도(일정 500 · 숙박 100, 보안 규칙과 같게)를 먼저 잰다.
- 상자에서 사진을 고르면(줄이는 데 시간이 걸림) 끝난 뒤 가장 새 값에 넣고, 그사이 상자가 바뀌었으면 버린다. 상자는 고치는 항목마다 key로 새로 그린다.
- 숙박 상호 줄 수는 CSS와 같게(띄어쓰기에서만 줄바꿈, 긴 낱말은 끊음) 재고, 웹 글꼴이 오면 다시 잰다.
- 지도 상자(`.mapCard`)는 `isolation: isolate`로 한 층에 가둔다. Leaflet 안의 층(z-index 400 · 1000)이 밖으로 새면 위의 타임라인 · 펼친 상자를 덮는다. 타임라인의 펼친 상자 높이는 callback ref + ResizeObserver로 요소가 바뀔 때마다 다시 잰다.

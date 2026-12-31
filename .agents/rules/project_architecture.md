# plans 프로젝트 아키텍처 규칙

## 기술 구성
- React 18 + Vite 5 + TypeScript. 지도는 SVG 행정구역 보기와 Leaflet + OpenStreetMap.
  - 행정구역 보기(`RegionMap`)도 거리 지도처럼 휠 · 두 손가락 · 두 번 누르기로 확대하고 끌어서 옮긴다(viewBox를 바꿈, 처음 보기의 최대 12배. 일본이 들어간 넓은 지도는 화면 폭이 경도 약 0.7도가 될 때까지). 4px 넘게 끌면 구역 고르기로 보지 않는다. 선(non-scaling-stroke)과 이름 크기는 배율로 나눠 화면에서 같게 둔다. 경계 자료가 바뀌면 전체 보기로 돌아간다.
  - 처음 보기(`homeView`)는 1km²보다 작은 조각(`HOME_MIN_KM2`, 독도 같은 먼 바위섬)을 빼고 맞춘다(사용자 결정, 2026-12-19: 국내 지도를 독도 없는 옛 경계 때와 같은 크기 · 이름으로). 좌표는 경계 전체로 두므로 줄이거나 끌면 독도까지 닿는다.
  - 이름표 크기는 그 지도에 그린 큰 구역의 단계를 광역(1)으로 센다(`labelLevel`): 서울 자치구 지도의 구 이름은 시도 이름 크기.
  - 경계를 받지 못하면(처음인데 연결이 없음) 「지도 자료를 받지 못했습니다. 연결되면 받습니다.」를 보이고, 연결이 돌아오면(`online`) 또는 30초마다 다시 받는다(`useRetry`). 세계지도도 같다(받을 때까지 이웃 나라 땅 없이 그림).
- 데이터는 **SH BYOS 표준(`sh-byos/1.0`, `plan.v1`)** 기반 Local-First `IndexedDB`(`sh-byos-plans-v1`) + Google 로그인 시 Google Drive(`drive.file`, `My Drive/iseohyun-data/plans/`) 양방향 동기화(`services/byosStorage.ts`, `services/planStore.ts`). 영수증 · 숙박 캡처 이미지는 `plans/assets/`로 분리(`AssetImg.tsx`). 2-스텝 안전 전환용 `services/firestoreMigrate.ts`로 기존 Firestore 플랜 일괄 이전 지원.
- 같은 플랜을 여러 곳(다른 기기 · myLore의 구글 캘린더 연동 · LLM)에서 고치면 통째로 고르지 않고 **칸마다 합친다**(사용자 결정, 2026-12-27, `services/planMerge.ts`). 공통 조상은 Drive와 마지막으로 같았던 문서(`StoredDocRow.base`, 고칠 때 `baseForEdit`로 이어 준다).
  - 한쪽만 고친 칸은 그 값, 같은 칸을 양쪽에서 고쳤으면 늦게 고친 쪽(문서의 `meta.updatedAt`). 일정 · 숙박 · 플랜 B는 id로 짝을 맞춘다. 장소(이름 · 주소 · 좌표 · 지역)와 이동(`move` · `moveAfter`)은 한 덩이. 공통 조상을 모르면 한쪽에만 있는 것을 모두 남긴다.
  - 올리기 직전에 Drive의 `modifiedTime`을 다시 보고, 바뀌었으면 다시 합친다. 읽지 못한 Drive 문서 위에는 쓰지 않는다. Drive에는 조건부 쓰기가 없어 확인과 쓰기 사이의 짧은 틈은 남는다.
  - 문서에 칸을 더할 때 서로 맞물리는 칸이면 `PLACE_KEYS` · `WHOLE_KEYS`에 넣는다. 고치면 `node scripts/merge-test.mjs`.
- 주소 → 좌표는 OpenStreetMap의 공개 Nominatim 서버(`src/services/geocode.ts`). 좌표 → 시도 · 서울 자치구(일본은 도도부현)는 지도 자료 저장소에서 받은 경계 자료로 기기 안에서 정한다(`src/services/regionLookup.ts`).
- 지도 자료(2026-12-19): 경계 · 세계지도 · 큰길은 앱에 넣지 않고 지도 자료 저장소(GitHub 공개 저장소 iseohyun/geo)의 GitHub Pages(`GEO_BASE`, services/geo.ts)에서 받는다. 자료 목록 `catalog.json`과 거기 적힌 파일만 받는다(WebApp Common GUI 「지도 자료」).
  - 받기는 자료 저장소의 견본 모듈 `client/geo-store.js`(MIT)를 고치지 않고 복사한 `services/geo-store.js`가 한다(타입은 `geo-store.d.ts`, 앱이 함께 쓰는 받는 곳은 `geoStore()`). `catalog.json` → 묶음 목록(manifest) → 파일에 `?v=<hash>` → hash가 맞을 때만 Cache Storage `geo-v1`에 저장 → 새 판을 받지 못하면 저장한 옛 판. 받지 못한 파일은 30초 동안 다시 묻지 않고, 연결이 돌아오면 바로 묻는다. 원본이 바뀌면 다시 복사한다.
  - Cache Storage가 없거나(보안 연결이 아닌 주소) 열리지 않으면 메모리에 두고, 저장이 실패하면(공간 모자람) 저장만 건너뛴다(`safeCacheStorage`). 받은 자료로는 그대로 그린다.
  - 지금 그릴 자료는 연결 종류와 상관없이 바로 받는다.
  - 미리 받기(`services/mapPrefetch.ts`): 앞으로 30일 안에 일정(숙박 포함)이 있는 플랜의 범위(`planGeoWants`: 세계지도 · 일정이 든 나라의 1 · 2단계 · 일정 범위 +0.2°의 큰길 칸)를 `geoStore().want`로 알린다. 설정 `mapPrefetch`(`wifi` · `always` · `never` · 정하지 않음 `null`)는 `connectGeoPrefetch`로 geo.ts에 건다(geo.ts는 앱의 다른 모듈을 부르지 않는다). 저절로 받을지는 `geo-store.js`의 `policy()`. 화면(「지금 받기」 · 묻는 서랍 · 설정 두 줄)은 `components/MapPrefetch.tsx`.
  - 지도 받기(오프라인, `services/offline.ts`): 플랜 하나가 한 묶음. 화면 파일은 서비스 워커와 같은 캐시 `plans-v1`에(`shellUrls`: 첫 화면 · 스크립트 · 스타일 · 아이콘 · manifest · 글꼴. 개발 서버의 모듈은 빼므로 dev에서는 몇 개뿐), 지도 자료는 `getMode: 'never'`로 따로 만든 `makeGeoStore`의 `downloadNow`로. 받은 기록은 localStorage `plans_offline_v1`. 로그아웃(`signOutUser`)에서 `clearOffline`, 끝난 날 7일 뒤 그 플랜의 기록을 지운다. 자동은 출발 7일 전 ~ 끝나는 날, `policy().auto`일 때만 하루 한 번(`autoOffline`).
  - 미리 받기 · 오프라인을 고치면 `node scripts/prefetch-test.mjs`(지어낸 플랜만)를 돌린다.
  - 경계 자료 열쇠 「나라/단계[/든 광역[/판]]」(`parseGeoKey`): 국내 시도 `kr/1`, 서울 자치구 `kr/2/11/fine`(크게 보므로 더 자세한 판), 일본 도도부현 `jp/1`, 시정촌 `jp/2/jp40`(들른 현 것만). 판을 적지 않으면 자세한 판(detail).
  - 국내 경계: 통계청 SGIS 행정동 경계를 vuski/admdongkor가 개편 이력대로 고친 판(ver20261001)을 자료 저장소가 시도 · 시군구로 합치고 줄인 것. 코드는 통계청 코드(11 · 11010). 독도 · 마라도도 구역 안에 든다. 출처 `KOREA_GEO_CREDIT`는 국내 경계를 그린 지도의 출처 자리(`RegionMap` 오른쪽 아래, 범례 아래 · 큰길 출처 위)와 앱 정보(`AboutPage`)에 적는다(사용자 결정, 2026-12-19). 좁은 폰(`BP.phone` 560px 이하)에서는 지도에서 숨긴다(WebApp 「지도」 출처는 600px이지만 plans 폭 기준은 `BP` 한 곳).
  - 일본 경계: 국토수치정보 행정구역 데이터(N03, 2026-01-01, 일본 국토교통성, CC BY 4.0)의 간략화 가공본을 자료 저장소의 `tools/build-jp.mjs`가 도도부현 · 시정촌으로 만든 것. 독도가 들어 있으면 멈추고, 다른 구역 안에 박힌 조각(飛び地)은 바깥 구역의 구멍으로 뚫는다.
  - 일본 경계를 그린 화면에는 출처 `JAPAN_GEO_CREDIT`(services/geo.ts)를 적는다(이용 규약: 출처와 가공했음을 함께). 일본 코드는 jp를 붙여(jp40 · jp40133) 국내 코드(11 · 11010)와 섞이지 않게 한다.
  - 일본 한자(数 · 内 · 区 …)는 맑은 고딕에 없고 한국어 Windows 기본 상태에는 일본어 글꼴도 없다. `--font-body` 끝에 일본어 글꼴을 두고, 웹 글꼴 Noto Sans JP는 일본 일정 · 가져온 플랜이 있을 때와 문서 정보 화면(일본 경계 출처)에서만 붙인다(`services/fonts.ts`).
    - 설정의 글꼴(`FONTS`)이 `--font-body`를 일본어 글꼴 없는 목록으로 덮으므로, 일본어로 적은 글(일본 경계 출처)은 `lang="ja"`로 감싸 `base.css`의 `:lang(ja)`가 일본어 글꼴을 먼저 쓰게 한다.
  - 경계 · 큰길을 만드는 도구는 모두 지도 자료 저장소에 있다(국내 `tools/build-kr.mjs` · 일본 `tools/build-jp.mjs` · 큰길 `tools/build-roads.mjs`, 원본 받기 `tools/fetch.mjs`, 순서는 그 저장소의 `tools/README.md`). 이 앱에는 받는 코드만 둔다(WebApp Common GUI 「지도 자료」). 다시 만들 때: 그 저장소에서 만들기 → `node tools/catalog.mjs` → 받기 시험 → 이 앱의 시험(아래) → 커밋 · 푸시(geo 저장소의 일).
  - 시험(`map-test` · `region-test` · `road-test`)은 옆 폴더의 자료 저장소(`../geo`, 다른 곳이면 `GEO_DIR`)를 Pages 주소처럼 읽는다(`scripts/geo-fake.mjs`, 네트워크 안 씀). 없으면 자료가 드는 시험만 건너뛴다.
- 큰길 자료(2026-12-18, 지도 자료 저장소의 `roads/`): OpenStreetMap 큰길(motorway · trunk · primary와 그 연결로)을 교차로 그래프로 만든 1°×1° 칸 파일(`<위도>_<경도>.json`)과 묶음 목록(`roads/manifest.json`, 칸마다 hash). 지금은 한국 · 일본.
  - 만들기(지도 자료 저장소에서): `node tools/fetch.mjs roads`(Geofabrik 나라별 추출본 .osm.pbf, 저장소 밖 캐시로) → `node --max-old-space-size=8192 tools/build-roads.mjs` → `node tools/catalog.mjs`. 나라를 모두 함께 다시 만든다(칸 파일을 지우고 다시 씀). 큰길을 만들 나라는 그 저장소의 `sources.json` `roads.countries`.
    - 제주 · 울릉은 보조 간선(secondary)도 넣는다(`sources.json` `roads.secondary`의 범위). 국도가 지방도로 바뀌어 일주도로가 OSM에 secondary로 적혀 있어, 이것을 넣지 않으면 섬 안 구간이 모두 곧은 선이 된다.
  - 앱은 플랜이 지나는 칸만 받아(`geoStore().roads`) 브라우저 안에서 길을 찾는다(`services/roads.ts`, A*). 플랜 좌표를 바깥 길 찾기 서버로 보내지 않는다.
  - 어느 구간을 큰길로 이을지는 `components/roadLegs.ts`(비행기 · 기차 교통편에서 떠나는 구간, 철길 · 뱃길 · 도보 수단은 뺌)와 `roads.ts`의 기준(1.5km 안 · 큰길까지 5km 넘게 · 이어지지 않음 · 곧은 거리의 4배 넘게 돌아감이면 곧은 선)이 정한다.
  - 계획 보기의 행정구역 지도(`RegionMap`)는 확대하면(화면 폭이 경도 3도 아래) 보이는 범위의 칸을 받아 큰길을 배경으로 흐리게 그린다(`roadLinesIn`).
  - 출처: 자료와 가공본은 ODbL을 따른다. 큰길(이동선 · 배경)을 그린 행정구역 지도 오른쪽 아래에 `ROADS_CREDIT`를 적는다(거리 지도는 Leaflet 출처). 실제 보기에서 재생 점이 큰길을 따라갈 때도 적는다.
- 일본 철도 편 찾기(사용자 결정, 2026-12-30, `services/transitous.ts`): 일본 안 구간에서 교통편 「대중교통」 · 「KTX · 기차」를 고르면 공개 길찾기 Transitous(MOTIS API)의 후보를 최대 5편(신칸센이 섞이면 신칸센을 뺀 3편 더) 보이고, 고른 편만 `move.info.railLegs`(열차별 시각 · 역 · 줄인 선로 좌표)로 저장한다. 버스는 찾지 않는다.
  - 바깥으로 보내는 것은 두 지점의 좌표와 시각뿐이고, 이 둘을 골랐을 때만 보낸다.
  - 나라는 `transitCountryAt`이 좌표로 정한다. 한국 네모 범위에서 대한해협 남쪽(규슈 · 쓰시마 · 산인)을 계단으로 잘라 내며, `transit-test`가 두 나라의 모든 역으로 확인한다.
  - transit 저장소의 일본 지하철에는 역 순서가 없으므로 길찾기(`findSubwayConnection`)에 쓰지 않는다. 역 이름 · 위치에만 쓴다.
  - 이용 규칙: 비상업 · 오픈소스 앱, 출처 링크(후보 · 상세 서랍의 `sourceUrl`과 문서 정보 화면) 표시. 자주 부르면 429로 거절하므로 한 번에 하나만 부르고 같은 검색은 기억한다. 전국 철도 자료는 라이선스 표시가 없으므로 내려받아 transit 저장소에 넣지 않는다.
  - 찾는 시각(`railQueryTime`): 앞 일정의 끝 시각에 떠남 → 없으면 다음 일정 시각까지 닿음 → 앞 일정 시각 → 09:00. 갈아타는 시간은 7분 이상.
  - 시간표는 약 80일 뒤까지만 있다. 먼 날 · 지난 날은 같은 요일로 찾고 `guidance`로 알린다. 응답의 요금 칸은 늘 비어 있어 아래 「예상 요금」으로 셈한다.
  - 찾지 못하거나 연결이 안 되면 예전 어림 후보를 까닭과 함께 보인다. 고치면 `node scripts/transitous-test.mjs`(네트워크 안 씀, 실제 서버는 `--live`).
- 일본 예상 요금(사용자 결정, 2026-12-31, `services/japanFare.ts`): JR규슈(신칸센 빼고) · 오사카 메트로만 회사 공개 요금표의 숫자로 셈하고 나머지는 「요금 모름」으로 둔다. 패스 · 할인 · 성수기 더하기는 넣지 않는다.
  - 숫자만 저장소에 둔다(회사 문서는 넣지 않음). 요금표가 바뀌면 숫자 · `FARE_SOURCES`의 `since` · `checkedOn` · `move-test`를 함께 고친다.
  - 거리는 줄이기 전 선로 좌표로 잰다(`transitous.ts`가 후보를 만들 때 셈해 `move.info.fare`에 저장). 요금 구간의 경계 가까이는 범위로, 견줄 때는 `fareYen`의 값 하나로.
  - Yahoo!乗換案内은 사용자가 눌러 여는 주소만 만든다. 앱 · 시험이 읽어 오지 않는다. 사용자가 직접 적은 요금(`fare.manual`)이 셈한 값보다 먼저다.
  - Transitous는 더 빨리 닿는 편이 있으면 느린 편을 주지 않는다. 그래서 신칸센이 섞이면 신칸센을 뺀 편을 한 번 더 찾고(부르기 두 번까지), 특급뿐이면 「보통열차만 타면」 요금을 함께 적는다.
- 일본 지하철 경로(사용자 결정, 2026-12-31, `transitRecommend.ts`의 `japanRailRec` · `services/subwayNames.ts`): 걷기와 지하철로만 이어진 후보는 「지하철」 경로 하나로 적고, 걷기 · 열차를 한 목록에 차례대로 보인다. 지도의 출발 · 도착 핀은 역이 아니라 실제 장소에 둔다.
  - 지하철인지는 운영사와, 두 역이 transit의 같은 `subway` 노선에 함께 있는지로 가린다.
  - 후보가 모두 같은 노선 · 같은 역이면(시각만 다름) 고른 후보에 「only」 배지(`isOnlyRoute`). 버스는 찾지 않으므로 「철도로는 이것뿐」이라는 뜻이다.
- 지하철 노선 켜기(사용자 결정, 2026-12-31, `services/subwayLines.ts`, 설정 `mapSubway`): 플랜 화면 상단 단추. 켜면 플랜에 있는 나라의 노선을 행정구역 지도 · 거리 지도에 공식 색으로 그린다. 노선 자료는 transit의 `subway`를 켰을 때만 받는다. 직통 운행 · 급행 이름의 노선은 그리지 않는다. 노선 · 경로 이름표는 `components/pathLabels.ts`(`PathIndex` · `placeBeside`)로 선을 덮지 않는 자리에만 놓고, 없으면 그리지 않는다.
- 한 구간에 이동 여러 개(사용자 결정, 2026-12-31, `services/moveOptions.ts`): `move` · `moveAfter`가 채택한 이동이고 나머지는 그 안의 `others`(`id` · `shown`)에 둔다. 채택 포함 6개까지. 시간 계산 · 지도 선은 채택한 것만 쓴다.
- 숙소는 일정과 같은 줄(사용자 결정, 2026-12-31, `services/stayOrder.ts`): 체크인 날짜 · 시각 자리에 한 번. 이동의 앞뒤 · 저장할 자리 · 지도 거점도 이 파일에서만 정한다. 고치면 `node scripts/stay-test.mjs`.
- 주차(`services/parking.ts`): 일정은 `details.parking`, 숙소는 `parking`(`onsite` · `note` · `lots` 26개까지). AI가 적은 값이므로 읽을 때 `parkingOf`로 다듬는다.
- 플랜 기본정보 `basics.text`(사용자 결정, 2026-12-31, `services/planBasics.ts`): 사용자가 적는 자유 글 하나. 앱은 먼저 찾을 교통편만 읽고(`travelOf`) 나머지는 AI가 읽는다. 일행 이름이 들어갈 수 있어 공유 사본에는 넣지 않고, 저장소에 실제 글을 예시로 쓰지 않는다.
- AI 입력 가이드(`services/guides.ts`): 기본 글은 `public/guides/`, 고친 글은 Drive `guides/{id}.guide.json`(kind `guide`). 일정 · 숙소의 칸 이름을 바꾸면 기본 글의 예시도 함께 고친다(`stay-test.mjs`가 예시를 읽어 본다).
  - 이동을 고칠 때는 `patchEntry`로 통째로 쓰지 말고 `planStore.ts`의 `changeMove`와 `moveOptions.ts`의 함수를 쓴다(후보가 사라지지 않게). 일정 편집 상자는 `move`를 넣지 않는다.
  - 합치기는 이동 하나를 통째로 고르고(`WHOLE_KEYS`), 공유는 메모를 넣을 때만 함께 나간다. 요금 · 여러 이동을 고치면 `node scripts/move-test.mjs`.
- ◀ ▶ 재생(2026-12-19): 큰길 경로(`useRoadLegs`)와 실제로 지나간 길(`legsOf`)은 계획 · 실제 보기 모두 구한다. 선을 그릴지는 `routeLines`(계획 보기만)가, 재생 점이 갈 길은 `via`(실제) → `road`(큰길) → 곧은 선 차례가 정한다.
  - 지도가 맞출 범위는 `components/playFrame.ts`의 `dayFramePoints`(그날 약속 · 그 사이 길 · 전날 마지막 약속에서 오는 길)가 두 지도에 함께 준다. `scripts/map-test.mjs`가 시험한다.
  - 행정구역 지도는 `fitPoints`로 맞춘 보기로 0.8초(`GLIDE_MS`) 옮긴 뒤 점을 움직인다(가운데는 곧게, 폭은 배율 비로). 옮기는 동안 장소 이름 자리 · 큰길 배경은 옮겨 갈 보기(`playView`)로 미리 정해 글이 흔들리지 않게 하고, 끌기 · 휠 · 두 손가락 · 두 번 누르기 · 전체 보기(`userMoveRef`)가 오면 멈춘다.
  - 거리 지도는 `flyToBounds`(0.8초, 가장자리 40px, 최대 15)를 하고 `moveend`(오지 않으면 잠시 뒤)에 점을 움직인다. 같은 범위면 바로 움직인다. 재생으로 고른 약속은 고른 약속 따라가기(`selected`)에서 지도를 옮기지 않는다.
  - 길 찾기 · 칸 자료를 고치면 `node scripts/road-test.mjs`(지도 자료 저장소의 칸 자료로, 공개된 장소 좌표만)를 돌린다.
- 지도 고정(리모컨의 자물쇠, 2026-12-19, Plans 계열 v0.1.2 `map-lock`): 규칙과 기기별 처음 상태(`touchFirst`, `(pointer: coarse)`면 고정)는 `components/mapLock.ts`(`useMapLock` · `asksToMove`), 자물쇠 단추 · 지도 안 알림 · 전체 보기 뒤 초점은 `MapLockParts.tsx`. 확대 · 축소 단추(+ · −)는 Leaflet 기본 것까지 두지 않는다.
  - 행정구역 지도는 고정 중에도 포인터를 받아 옆으로 밀기 · 마우스 끌기면 켤지 묻고(`lockPtr`), 두 번째 손가락이 오면 풀고 그 두 손가락으로 바로 확대한다. 휠은 세로면 화면 굴리기 그대로, 옆이면 묻기, Ctrl+휠이면 풀고 확대. 전체 보기 단추는 처음 보기(`home`)와 다를 때만(`atHome`).
  - 거리 지도(PlanMap · OverseasMap)는 Leaflet 처리기를 끄고 `leafletBase.ts`의 `watchLockedGestures`가 손짓을 본다(상자에 `touch-action: pan-y`인 `.lockedBox`). 전체 보기 단추는 `awayFromFit`(fitBounds와 같은 셈)으로 옮겨졌을 때만 보인다.
  - 플랜 화면의 두 지도는 `PlanPage`의 `mapLocked` 하나를 함께 쓴다(지도를 바꿔도 그대로). home · 국외 보기의 지도는 저마다 따로 정한다. 고정 상태는 기억하지 않는다.
  - 켤지 물을 손짓(`asksToMove`)은 `scripts/map-test.mjs`가 시험한다. 터치 스크롤 · 두 손가락은 실제 폰이나 터치 흉내(CDP `Emulation.setTouchEmulationEnabled` + `Input.dispatchTouchEvent`)로 본다.
- 세계지도(2026-12-19): Natural Earth 1:10m 나라 경계(한국 시각, 퍼블릭 도메인) 244개를 지도 자료 저장소가 줄인 것(받기는 위 「지도 자료」). 쓰는 판은 자세한 판(`WORLD_LOD`, 화면 폭 경도 20°까지). 속성은 code(ISO 두 글자 소문자) · name(한국어, 짧은 이름이 있으면 shortName) · nameEn · center · bbox. 꼴이 바뀌면 `scripts/map-test.mjs`를 함께 고친다.
  - 행정구역 지도(`RegionMap`)는 지도 틀(경계 자료 전체)에서 반 폭씩 더 넓힌 범위(끌어서 닿는 곳)에 드는 다른 나라 땅을 `.foreign`(`--sunken`과 `--map-sea`를 섞은 색)으로 깐다. 자세히 그린 나라는 `coveredCountry`(1단계 경계 열쇠 → 나라 코드)로 알아 세계지도에서 뺀다.
  - 자세한 경계와 세계지도 경계는 맞닿는 곳에서 수 km씩 어긋난다(한국 · 북한 사이 대개 2 ~ 8km). 그 틈에 바다색이 보이지 않게 자세히 그린 나라의 세계지도 땅(`.seam`)을 이웃 나라 테두리 양쪽 10km 띠(SVG mask) 안에서만 자세한 경계 밑에 깐다.
  - 이웃 나라 이름은 보기가 바뀔 때마다 지금 보이는 가장 넓은 조각의 무게중심에 놓는다(그 조각 안이고 자세한 구역 밖일 때만, 다른 구역 이름보다 나중 차례).
  - 지도에 그릴 한국 약속이 없는 일본 여행은 일본 경계만 받고(`PlanPage`의 geoKey) 한국은 세계지도 땅으로 그린다.
- 장소 이름 자리(`components/callouts.ts`, 2026-12-19): 점에서 6가지 거리(30 ~ 140px) × 14방향 후보 중, 점 · 이동선 · 놓인 이름 · 끌줄을 덮지 않고 끌줄이 다른 점 · 이름을 지나지 않는 자리에서 비용(거리 · 왼쪽 · 기울기 · 끌줄 엇갈림과 가까움 · 이동선 가로지름 · 자기 이동선 방향 · 처음 보기 밖 · 이웃 점 쪽)이 가장 작은 곳을 고른다. 놓을 곳이 없으면 그 이름은 뺀다(풍선 글은 남음).
  - 재생 · 강조한 점이 먼저, 그다음 붐비는 점부터 고른다. 일정 · 날짜를 고르거나 올리면 그 약속의 이름만 놓고 나머지 점은 비켜 갈 장애물로만 쓴다. 구역 이름(`pickAreaLabels`)도 놓인 장소 이름 · 점 · 끌줄을 피한다.
  - 끌줄 · 밑줄은 `.leader`(`--alert`, 1px, non-scaling-stroke). 글자 폭은 canvas로 재고(`labelWidth`), 웹 글꼴을 다 받은 뒤에만 기억한다.
  - 이동선(`.seg`)은 모두 path로 그리고, 그 밑에 같은 꼴의 표면색 테두리(`.segCase`, 굵기 +3px)를 먼저 모두 깐다. 강조색이 어두운 바다와 대비가 낮아도(파랑 · 보라 · 빨강 1.5:1 안팎) 이동선이 보인다.
  - 고치면 `node scripts/map-test.mjs`(가짜 화면 좌표 · 공개 장소 이름만)를 돌린다. 이름 겹침 · 점이나 이동선 덮음 · 끌줄 엇갈림이 없어야 한다.
- 해외 여행 플랜(`abroadOf`)의 지도(행정구역 · 거리 지도)와 ◀ ▶는 `mapEntriesOf`(types/plan.ts)로 국내 공항 일정(국내 위치이면서 비행기 교통편이거나 이름 · 장소에 공항 · airport · 空港)을 뺀다. 타임라인과 저장된 일정은 그대로다.
- 배포는 GitHub Pages(GitHub Actions, `.github/workflows/deploy.yml`). 도메인은 `public/CNAME`.

## CSS 스타일링 정책 (2026-12-04 결정)
- **컴포넌트별 모듈형 CSS(CSS Modules)**. 컴포넌트마다 `이름.module.css`를 둔다.
- 전역 css는 `main.tsx`가 이 차례로 불러온다. 공유 파일 `tokens.css` · `shell.css` · `theme-icon.css` · `map.css`(WebApp Common GUI 원본을 고치지 않고 그대로 복사, 원본이 바뀌면 다시 복사하고 `manifest.json`의 hash와 맞춰 봄) → `app-tokens.css`(이 앱의 강조색 초록 · 위험색 · 일본어 글꼴) → `base.css`(초기화 · 글꼴 · 스크롤바 · 아이콘). 역할 아이콘 짝 `icon-roles.json` · `plans-icon-roles.json`도 같은 폴더에 원본 그대로 둔다(적합성 검사가 봄).
- 테마 아이콘의 색은 지금 테마와 상관없이 늘 같으므로 `theme-icon.css`와 사용자 테마 아이콘의 테두리 두 색(`SettingsParts.tsx`)만 역할 토큰 대신 색 값을 쓴다.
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
  - `branch`(선택, `'L'` · `'R'`)는 일정 나누기 · 합치기의 갈래(사용자 결정, 2026-12-19). 이름에 「[일정 분리]」가 있는 일정 뒤 ~ 「[일정 합체]」 앞에서만 쓰고, 없으면 두 갈래가 같이 하는 일정이다. 자리 계산은 `components/branches.ts`(`branchRoles` · `inSplitAt`), 그리기는 `PlanTimeline`. 고치면 `node scripts/branch-test.mjs`.
  - 일행(사용자 결정, 2027-01-01, `services/party.ts`): 나(`me`)와 `basics.companions`(문진을 부탁하는 일행과 같은 목록, `peopleOf`), 그리고 일정 · 숙박의 `who`(사람 id들, 없으면 모두)가 하나뿐인 기준이다. **앞뒤 일정을 배열의 옆 칸(`entries[i - 1]`)으로 찾지 않는다.** `partyOf`로 만든 party를 `arrivals` · `pathOf`(목록), `neighborsOf` · `moveSlots`(이동 자리), `stopLegs`(지도 선)에 넘긴다. party가 null이면(갈라진 적 없는 플랜) 예전과 같다. 일행을 적지 않은 옛 갈래(`branch`)는 두 사람으로 읽고 자료는 고쳐 쓰지 않는다.
    - `move` · `moveAfter`는 대표(나, 내가 없으면 첫 사람)의 이동이고, 다른 데서 오는 사람의 이동은 도착하는 일정의 `partyMoves`(`[{ who, ...Move }]`)에 둔다. `turn`(`'join'` · `'split'` · `'none'`)은 사용자가 직접 고른 성격이고 없으면 `turnsOf`가 정한다.
    - 동행자 이름은 공유 사본에 넣지 않는다(`shareParty`가 이름과 id를 A · B로 바꾸고, 그 사본만 `travelers` 칸을 갖는다). 고치면 `node scripts/party-test.mjs`.
  - `area`(지역명, 선택)는 타임라인에 세로로 적는 이름(예: 종로, 서현). 비우면 `areaOf`(planFocus.ts)가 정한다: 국외는 나라(일본은 도도부현의 한국어 이름: 후쿠오카), 서울은 자치구(종로), 그 밖은 주소의 동 · 읍 · 면(서현1동 → 서현) → 구 → 시 · 군 → 시도. 「경기」처럼 넓은 이름은 쓰지 않는다(사용자 결정, 2026-12-10).
  - `place`(장소 이름)는 사람이 보기 좋은 이름(예: 광화문역), `address`는 지도에서 찾을 주소(예: 서울특별시 종로구 세종대로 172). 한 칸에 섞어 적지 않는다. 화면에는 「이름(장소 이름)」으로 보인다.
  - `scope` · `regionCode` · `sigunguCode`는 저장할 때 정한다. 사용자가 고르지 않는다(`src/services/regionLookup.ts`). 차례는
    ① 검색 결과의 나라 코드(kr이 아니면 국외, jp면 일본 경계로 도도부현까지) → ② 검색 결과의 행정구역 이름(「제주특별자치도」, 「용산구」 …) →
    ③ 줄인 경계에서 빠지기 쉬운 먼 섬 표(독도 · 가거도 · 거문도 · 추자도) → ④ 경계 자료(점이 든 구역, 바닷가는 가장 가까운 구역.
    나라 코드 없이 가장 가까운 경계에서 약 25km 넘게 떨어지면 국내가 아니다 → 일본 경계 안(또는 25km 안)이면 일본, 아니면 국외).
  - 일본 일정은 scope 국외 · regionCode `jp40`(도도부현) · country 「일본」. 시정촌은 저장하지 않고 플랜 지도가 경계로 정한다. 일본 자료 전에 저장한 국외 일정(지역 코드 없음)은 상자에서 다시 저장할 때 다시 정한다.
  - 지역 판정을 고치면 `node scripts/region-test.mjs`(지도 자료 저장소의 실제 경계 파일로, 공개된 장소 좌표만)를 돌린다.
  - 일정을 고칠 때 핀을 옮기지 않으면 저장해 둔 지역을 그대로 쓴다. 핀을 옮기면 행정구역 이름(②)은 버리고 다시 정한다
    (검색 자리에서 조금 옮긴 것이면 나라 코드 ①은 그대로 쓴다).
  - 지역 코드는 통계청 옛 17개 시도 경계를 따른다. 2026-07-01 출범한 전남광주통합특별시도 광주(24) · 전남(36)으로 나눠 본다.
  - 위치 없이도 저장할 수 있다. 위치가 없는 일정은 「전체」와 해마다의 보기에만 들어간다.
- 숙박 예약 = `Stay`(src/types/plan.ts): `{ id, name, address?, addressEn?, checkIn, checkInFrom?, checkInTo?, checkOut, checkOutBy?, price?, currency?, vatIncluded?, payment?('prepaid'|'onsite'), site?(예약 사이트), bookingNo?, pin?, guestName?, guestNameEn?, email?, phone?, room?, breakfast?, cancelPolicy? }`. 예약자 연락처 · 예약번호 · PIN은 이 문서(본인 · 관리자만)에만 둔다. 저장소 · 페이지에 예시로도 실제 값을 쓰지 않는다. 보안 규칙은 숙박 100개까지(2026-12-08 배포).
- 기간 제한 공유 링크(사용자 결정, 2026-12-18): 최상위 컬렉션 `planShares/{열쇠}`(설계서 4-11 · 6장). 문서 id가 링크의 비밀 열쇠(`newShareToken`: 24바이트 무작위 → base64url 32자)다.
  - 받은 사람에게 원본 플랜(`plans/{uid}/plans`)을 열지 않는다. 고른 날짜 · 칸만 담은 **사본**(`plan`)을 링크 문서에 두고 그것만 읽게 한다. 기한(`expiresAt`) · 받는 사람(`audience` · `emails`, 메일 확인된 구글 계정)은 보안 규칙이 막는다.
  - 사본에 넣는 칸은 `services/share.ts`의 칸 목록(ENTRY_BASE · TRANSPORT_BASE · STAY_BASE와 메모 · 좌석 · 예약 묶음)에 적힌 것뿐이다. 새 칸을 모델에 더하면 이 목록에 넣을지 정한다(넣지 않으면 받은 사람에게 가지 않음). 영수증 사진 · PIN · 예약자 메일 · 예약 화면 주소 · 캡처 · `src` · `source`는 넣지 않는다.
  - 사본 맞추기는 주인 앱의 `useMyShares`(services/hooks.ts): 플랜을 오류 없이 받은 뒤 내 링크를 구독하고, 사본 지문(`hash`)이 다르면 다시 쓰고, 기한이 지난 링크는 지운다. 목록에 없는 플랜의 링크는 지우지 않는다(기기 사본이 늦을 수 있음). 플랜을 지울 때 `deletePlan`이 그 플랜의 링크를 지운다.
  - 받은 사람 화면은 `SharedPlanPage` → `PlanReadOnly`(PlanEditor의 `readOnly`: 고치는 단추 · 출처 줄을 숨기고 저장 함수를 넘기지 않음). 기한은 규칙이 막고, 열어 둔 화면은 30초마다 기한을 다시 본다.
  - 고르기 · 사본 · 기한 계산을 고치면 `node scripts/share-test.mjs`(지어낸 플랜만)를 돌린다.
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
- 로그인 전에는 Firestore를 읽지 않는다(`usePlans`는 uid가 있을 때만 구독). 예외는 공유 링크 화면(`#s/{열쇠}`) 하나로, 그 링크 문서만 읽는다.
- 공유 링크 열쇠는 비밀 값이다. 저장소 · 콘솔(console 출력)에 남기지 않는다. 시험에 쓴 링크는 시험이 끝나면 끊는다(시험 플랜을 지우면 함께 끊김).

## 화면
- 화면 · 동작 설계는 **`docs/design-spec.md`(표준설계서)** 한 곳에 지금 유효한 것만 둔다. 사용자가 화면을 새로 정하면 그 문서를 고치고 「결정 기록」에 날짜를 적는다. 이 파일에는 구현 규칙만.
- WebApp Common GUI와 그 Plans 계열을 따른다. 기록은 `.agents/rules/common-gui.md` 한 파일. 배포 워크플로가 빌드 전에 공개된 적합성 검사(`check-app.mjs`)를 돌리고, 오류면 배포하지 않는다.
- 화면 틀(레일 · 패널 · 헤더 · 본문 · 서랍)은 공유 파일 `shell.css`의 `cg-` 클래스로 그린다(`App.tsx`의 `cg-shell data-side={settings.railSide}`(기본 `right`) · `RightSidebar` · `HeaderBar`). 패널 상태는 칸마다: 전체는 설정 `panelOpen`(폭은 `panelWidth` 180~480px 드래그 조절·기억), 반쪽은 `App`의 `halfPanel`(처음 닫힘, 플랜 · 페이지를 고르거나 Esc면 닫음), 모바일은 서랍(`drawerOpen`, 가장자리 스와이프 여닫기 `services/drawerSwipe.ts`). 토스트는 공유 `.cg-toast` 대신 `HeaderBar`의 `Toast`(판보다 위)
- 폭 기준은 `src/constants/breakpoints.ts`의 `BP` 한 곳(세 칸 축 모바일 600 · 전체 1280, home 나란히 900). 화면 틀은 창 폭(`@media`, 스크립트는 `services/axis.ts`의 `useAxis`: mobile · half · full), home의 배치는 본문 상자 폭(`.content`의 `@container content`). CSS는 숫자를 그대로 적고 옆에 `BP` 이름을 단다. 고치면 `node scripts/layout-test.mjs`.
- 서비스 워커(`public/sw.js`, 캐시 `plans-v1`): 화면 파일은 네트워크 먼저(통신이 없으면 저장본), 글꼴은 저장본 먼저. 저장본의 빌드 파일은 가장 새 빌드 표시 둘의 것만 남긴다. 캐시 이름을 바꾸면 `offline.ts`의 `SHELL_CACHE`도 함께 바꾼다.
- 서랍 · 판(`BottomSheet` · `StayView` · `TransportView` · `MoveSheet` · `QuickSettings`)은 `document.body`에 portal로 그린다. 본문(`main`)이 `isolation: isolate`라 그 안에 그리면 헤더가 막 위로 올라온다.
- 타임라인은 줄마다 top을 계산해 absolute로 놓는다(`PlanTimeline`). 줄을 더하면 높이 상수(ENTRY_H · MOVE_H · MENU_H …)와 행 목록을 함께 고친다. 펼친 상자 높이는 ResizeObserver로 잰다.
- 설정은 `services/settings.ts` 한 곳: localStorage(`plans_settings_v1`), `SettingsContext`로 읽고, 보기 값은 `applyLook`이 CSS 변수(--text-scale · --font-body · --accent · --lane · --lane-opacity · --memo-opacity · --memo-scale)로 건다. 새 설정은 DEFAULTS · loadSettings 검사 · 설계서 표를 함께 고친다.
- 거리 지도 바탕은 `--map-bg`(테마와 상관없이 한 값). 기본 지도(`createBaseMap`)는 fadeAnimation 끔 · keepBuffer 4 · updateWhenZooming 끔. 가까운 곳은 panTo, 먼 곳만 flyTo. 지도는 `disposeMap`(leafletBase)으로 치운다(이동 중에 치우면 Leaflet 1.9 타이머 오류).
- 지도가 다시 맞추는 조건은 점 id 묶음이 바뀔 때뿐(pointsKey). 점 하나만 옮겨졌으면 그 점으로 flyTo.
- 판 겹침(`services/layers.ts`의 `useLayer`): 서랍 · 설정 판 · 메뉴 서랍은 열 때 판으로 초점을 옮기고 닫으면 돌려준다. Esc는 맨 위 판 하나만 닫는다. 새 판도 이 훅을 쓴다.
- 링크로 여는 사용자 주소(예약 화면 `bookingUrl` 등)는 `safeUrl`(constants/platforms.ts)로 http · https만 받는다. 저장할 때와 그릴 때 모두.
- 저장: `saveEntry`는 상자가 보내지 않은 칸(`move` · `moveAfter` · `meal` · `branch` 등 `KEEP_KEYS`)을 트랜잭션 안의 최신 값으로 지킨다. 일정 · 숙박 저장 모두 문서 크기(900KB)와 배열 한도(일정 500 · 숙박 100, 보안 규칙과 같게)를 먼저 잰다.
- 상자에서 사진을 고르면(줄이는 데 시간이 걸림) 끝난 뒤 가장 새 값에 넣고, 그사이 상자가 바뀌었으면 버린다. 상자는 고치는 항목마다 key로 새로 그린다.
- 숙박 상호 줄 수는 CSS와 같게(띄어쓰기에서만 줄바꿈, 긴 낱말은 끊음) 재고, 웹 글꼴이 오면 다시 잰다.
- 지도 상자(`.mapCard`)는 `isolation: isolate`로 한 층에 가둔다. Leaflet 안의 층(z-index 400 · 1000)이 밖으로 새면 위의 타임라인 · 펼친 상자를 덮는다. 타임라인의 펼친 상자 높이는 callback ref + ResizeObserver로 요소가 바뀔 때마다 다시 잰다.

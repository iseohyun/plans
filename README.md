# Plans

개인 이동 일정과 위치를 행정구역 지도와 히스토리 그래프로 요약하는 웹앱입니다. 주소: https://plans.iseohyun.com

- 일정 데이터는 이 저장소에 없습니다. Firebase Firestore에 있고, 로그인한 본인만 읽고 쓸 수 있습니다(`firestore/plans.rules`).
- 헤더의 + 로 플랜(제목)을 만들고, 플랜마다 일정(날짜 · 시간 · 위치 · 이름)을 넣습니다.
- 위치는 주소나 장소 이름으로 찾거나(국내는 카카오, 해외는 OpenStreetMap Nominatim. 「찾기」를 눌러야 검색) 지도를 눌러 정합니다. 핀은 끌어서 옮길 수 있습니다.
- 오른쪽 사이드바의 「리스트 보기」에 플랜이 최근 것부터 나옵니다(이름 · YY/MM). 누르면 그 플랜으로 갑니다.
- 화면: 한 화면에 지도(시도 · 서울 자치구별 일정 수, 국외는 점과 이동 경로) · 플랜 목록(누르면 일정 펼치기) · 히스토리(GitHub 기여 그래프 모양). 플랜 화면은 타임라인과 이동 경로 지도, 재생.
- 국내 주소 검색에는 카카오 JavaScript 키가 필요합니다. 카카오 개발자 사이트에 앱을 만들어 카카오맵을 켜고 JavaScript SDK 도메인을 등록한 뒤, 저장소의 Actions 변수 `VITE_KAKAO_JS_KEY`에 넣고 다시 배포합니다. 키가 없으면 국내도 Nominatim으로 찾습니다.
- 해외 주소 검색은 [Nominatim 이용 규칙](https://operations.osmfoundation.org/policies/nominatim/)을 따릅니다. 지도와 검색 결과: © OpenStreetMap 기여자.
- 지도 자료(경계 · 이웃 나라 땅 · 큰길)는 이 저장소에 넣지 않고 지도 자료 저장소 [iseohyun/geo](https://github.com/iseohyun/geo)의 GitHub Pages에서 받습니다. 받은 자료는 기기에 저장해 두고 다시 씁니다.
  - 국내 행정구역: 통계청 SGIS(공공누리 제1유형)의 행정동 경계를 vuski/admdongkor(CC BY 4.0)가 가공한 것을 시도 · 시군구로 합쳐 줄인 것.
  - 일본 행정경계: 出典：「国土数値情報（行政区域データ）」（国土交通省）をもとに加工(N03 2026-01-01 기준, CC BY 4.0, 간략화 · 병합, 독도 없음). 만드는 도구: 지도 자료 저장소의 `tools/build-jp.mjs`.
  - 이웃 나라 땅: Made with Natural Earth(1:10m 나라 경계, 한국 시각, 퍼블릭 도메인)를 줄인 것.
  - 큰길: © OpenStreetMap 기여자(ODbL). 만드는 도구: 지도 자료 저장소의 `tools/build-roads.mjs`.

실제로 써 보며 정한 화면 · 데이터의 까닭은 [docs/lessons-from-use.md](docs/lessons-from-use.md)에 있습니다.

## 개발

```powershell
npm.cmd install
npm.cmd run dev     # http://localhost:5180
npm.cmd run build
```

`main`에 푸시하면 GitHub Actions가 GitHub Pages로 배포합니다.

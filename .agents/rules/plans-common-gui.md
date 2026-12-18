# Plans Common GUI 동기화 기록

- 기준 판(처음 따른 판): v0.1.0 (2026-12-14)
- 확인한 판: v0.1.3 (2026-12-19)
- 원본: 홈페이지 저장소의 `sh-standard/plans-common-gui/` (rules/*.md, icons.svg)
- 이 앱은 Plans Common GUI의 **견본 앱**이다. 규칙을 바꿀 때는 이 앱을 먼저 고치고 그 동작을 표준 문서로 옮긴다. WebApp Common GUI 기록은 `common-gui.md`에 따로 둔다.

## 이 앱이 Plans Common GUI와 다르게 한 것

| 항목 | 이 앱 | 까닭 |
| :--- | :--- | :--- |
| home 배치 경계 | 본문 상자 폭 900px(`@container content`, 창 폭이 아님). 쌓였을 때 헤더 맨 앞에 「지도 붙이기」 | WebApp container-breakpoints · map-pin을 받으며 사용자가 정함(2026-12-19). 표준(창 960px)을 이쪽으로 옮길 후보 |

## 항목별 결정

| 항목 ID | 판 | 결정 | 날짜 | 메모 |
| :--- | :--- | :--- | :--- | :--- |
| no-header-tabs | v0.1.0 | 적용 | 2026-12-14 | 이 앱에서 옮긴 규칙 |
| right-sidebar | v0.1.0 | 적용 | 2026-12-14 | |
| header-order | v0.1.0 | 적용 | 2026-12-14 | |
| entry-route | v0.1.0 | 적용 | 2026-12-14 | |
| read-edit-mode | v0.1.0 | 적용 | 2026-12-14 | |
| two-settings | v0.1.0 | 적용 | 2026-12-14 | |
| bottom-sheet | v0.1.0 | 적용 | 2026-12-14 | |
| share-sheet | v0.1.0 | 적용 | 2026-12-14 | |
| map-remote | v0.1.0 | 적용 | 2026-12-14 | |
| region-map | v0.1.0 | 적용 | 2026-12-14 | |
| period-stepper | v0.1.0 | 적용 | 2026-12-14 | |
| map-app-open | v0.1.0 | 적용 | 2026-12-14 | |
| timeline-rows | v0.1.0 | 적용 | 2026-12-14 | |
| install-offline | v0.1.0 | 적용 | 2026-12-14 | |
| plans-icons | v0.1.0 | 적용 | 2026-12-14 | |
| theme-discs-2 | v0.1.1 | 적용 | 2026-12-18 | 이 앱에서 옮긴 규칙 |
| sea-setting | v0.1.1 | 적용 | 2026-12-19 | 이 앱에서 옮긴 규칙 |
| map-lock | v0.1.2 | 적용 | 2026-12-19 | 이 앱에서 옮긴 규칙 |
| theme-icons | v0.1.3 | 적용 | 2026-12-19 | 이 앱에서 옮긴 규칙 |

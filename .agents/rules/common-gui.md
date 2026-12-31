# Common GUI 동기화 기록

> 원본: https://iseohyun.com/#/sh-standard/webapp-common-gui/rules/changes.md (계열: `…/series/plans/rules/changes.md`)
> 이 파일은 `common-gui-sync` 절차가 고친다. 「확인한 판」 · 「계열 판」 뒤에 나온 항목만 다음에 묻는다.

- 기준 판(처음 만들 때 따른 판): v0.5.9 (2026-11-25)
- 확인한 판: v0.7.0 (2026-12-21)
- 화면 틀: 씀
- 계열: Plans 계열
- 계열 판: v0.3.0 (2026-12-21) — 계열 기준 판 v0.1.0 (2026-12-14)
- 원본: 홈페이지 저장소의 `sh-standard/webapp-common-gui/` (rules/*.md, 공유 파일 manifest.json) · 계열 `series/plans/`

## 이 앱이 표준과 다르게 한 것

| 항목 | 이 앱 | 까닭 |
| :--- | :--- | :--- |
| 사이드바 위치 | Plans 계열 기본값은 오른쪽(`right`). 전체 설정 「레일 위치」로 왼쪽(`left`) · 오른쪽(`right`) 선택 가능(사용자 설정 우선) | Plans 계열 기본 오른쪽 + Common `rail-side` 적용(2026-12-22) |
| 헤더 필터 아이콘 | 두지 않음 | 사이드바의 보기 고르기가 필터 구실을 함 |
| 헤더 오른쪽 아이콘 | 지도 붙이기(home에서 쌓였을 때만) · 연필(플랜 화면에서만) · 공유(내 플랜 · 공유받은 플랜에서만 opt-in) · 설정(설정 화면에서는 숨기고 `i-undo` 되돌아가기 표시) · 메뉴(모바일 600px 이하에서만). 모바일에서는 초기화와 켜고 끄는 단추(자가용/대중교통 · Plan B · 이동 수단 · 지하철 노선)를 「…」 메뉴로(사용자 결정, 2026-12-31 · 2027-01-01). 새 플랜 + 는 사이드바 「리스트 보기」 머리에 둠 | 연필은 편집 모드가 아니라 「길게 눌러 편집」 안내 말풍선(사용자 결정, 2027-01-01). 공유 opt-in · 메뉴 모바일 전용 · 설정 `i-undo` 반영(2026-12-22) |
| 헤더 탭 | 두지 않음. 지도 · 플랜 목록 · 1년 잔디 보기를 한 화면에 둠 | 사용자 결정(2026-12-08, 한눈에 보이게) |
| 공통 아이콘 | `i-plus`(Plans 계열), `i-refresh`(Lucide `refresh-cw`), `i-trash`(Lucide `trash-2`)를 앱의 `public/icons.svg`에 더함. `i-maximize` · `i-minimize` · `i-undo`는 표준 원본 그대로. 지도 리모컨 확대 · 축소 단추 없음 | `map-saved-data-table` 개별 새로고침 · 삭제 아이콘 추가(2026-12-22) |
| 검색 결과로 옮겨 가기 | 주소 검색 결과를 고르면 핀을 확인하도록 배율 16 이상으로 옮김 | 「옮겨 가기」 규칙(화면 안이면 배율 유지)은 목록 고르기용. 여기서는 핀 위치를 확인해야 함 |
| 테마 아이콘 크기 | 모든 화면 아이콘만(이름은 `title` · 읽어 주기). 크기는 40px, 여섯 개씩 두 줄 | 표준 `theme-icon.css`(아이콘 전용) 적용, 터치 편의상 40px 유지(2026-12-22) |
| 사용자 테마 토스트 | 「테마: 사용자 · 세 색은 설정 페이지에서 고칩니다」 | 이 앱은 전체 설정을 「설정 페이지」라 부름(Plans 계열) |
| 단축키 | 정보 서랍 › 도움말 › 「단축키 · 사용예시」(`#help`)에서 안내(설정 페이지에는 두지 않음) | Common `rail-bottom` · `settings-sections` 반영(2026-12-22) |
| 지도 API 묶기 | 아직 없음 | 틀 단계, 국외 일정이 적음 |
| 지도 고정(`map-pin`) 이름 | 「지도 붙이기」(지도 아이콘, 켜면 채운 모양). 알림도 「지도 붙이기 — …」 · 「지도 붙이기 해제 — …」 | 지도 리모컨의 「현재 지도 잠금」(자물쇠)과 헷갈리지 않게(사용자 결정 2026-12-19) |
| home이 쌓였을 때 지도 높이 | 550px 그대로. 지도 붙이기를 켰을 때만 창 높이의 45%(280 ~ 420px)로 줄임(WebApp은 쌓이면 늘 45%) | 붙이지 않으면 화면째 넘기므로 지도를 줄일 까닭이 없음. 붙이면 목록 상자 자리를 남김 |
| 한눈에 보기 | Plans home(지도 · 플랜 목록 · 1년 잔디 보기 `HistoryGraph`)을 씀. 보기(전체 · 서울 · 국외 · 해마다)를 주소에 담아 세 칸이 같이 씀. 기간 막대 · 달 고르기 · 그달 목록은 두지 않음 | 플랜 단위로 보는 앱(Plans 계열 home 배치 + Common `year-view` 적용 2026-12-22) |
| 확대 · 이동 | 휠 · 끌기 · 두 손가락 · 두 번 누르기. 확대 · 축소 단추 없음. 최소 0.06배(세계지도 조망) ~ 최대 12배(일본 포함 지도는 경도 약 0.7°까지). 움직임은 리모컨 「현재 지도 잠금」으로 잠금 | Common `map-display-standard` · `map-viewport-cull` 반영(2026-12-22) |
| 경계선 그리기의 좌표 · 움직이는 동안 | 화면 px가 아니라 지도 좌표(viewBox)로 그리고, 움직이는 동안은 `transform` 대신 viewBox를 바꿔 옮김. 좌표 자리 수는 배율에 따라 화면 0.1px 안팎(0.125px 이하)이 되게. 이름표 · 약속 점 · 이동선은 움직이는 동안에도 늘 같은 크기로 다시 놓음(옮기기만 하는 것은 면 · 경계선 · 배경 큰길) | 이 앱의 지도는 viewBox로 확대 · 이동함(transform과 같은 효과). 이름표는 가볍고 배율에 따라 고르는 것이 바뀜 |
| 토스트 자리 | 공유 `.cg-toast`(헤더 안) 대신 `HeaderBar`의 `Toast`를 body에 그리고 헤더 끝에서 잼 | 현재 화면 설정 판 · 공유 서랍(`--z-drawer`)보다 위에 떠야 함. 헤더 안이면 그 판에 가려짐 |
| 헤더 제목 | `cg-title` 대신 앱의 `.title`(좁은 폰에서도 보임) · 왼쪽에 앱 아이콘(플랜 화면) | 플랜 이름을 폰에서도 보여야 함(Plans 계열 헤더 차례) |
| 반쪽 패널 | 레일의 리스트 보기로 덮어 열고, 플랜 · 페이지를 고르거나 Esc면 닫음. 덮개 없음(공유 shell.css 그대로) | 반쪽은 처음에 닫힘(세 칸 축) |

## Common 항목

| 항목 ID | 판 | 결정 | 날짜 | 메모 |
| :--- | :--- | :--- | :--- | :--- |
| map-route-badge-day-scroll-and-stay-zoom-exclude | 다음 판(미정) | 적용 | 2026-12-24 | `PlanMap.tsx` · `RegionMap.tsx`(경로 배지 `settings.showMoves` 연동) · `PlanTimeline.tsx`/`PlanPage.tsx`(`data-date` + `<`/`>`·재생 날짜 변경 시 해당 일자 자동 스크롤) · `playFrame.ts`/`PlanPage.tsx`(당일 확대 범위에서 숙소 출·도착 경로 제외) |
| map-entry-select-day-all-toggle-pulse | 다음 판(미정) | 적용 | 2026-12-24 | `PlanPage.tsx`(상세 경로 자동 복귀 · 동일 위치 반복 선택 `day ↔ all` `focusBounds` 토글 + `highlightPin`) · `PlanMap.tsx`/`RegionMap.tsx`/`MapMarks.module.css`/`RegionMap.module.css`(2회 확장 강조 펄스 애니메이션) |
| transit-stay-boundary-standard | 다음 판(미정) | 적용 | 2026-12-24 | `PlanPage.tsx`(`stayBefore`/`stayAfter` 숙소 경계 · `resolveMovePoints` `board`/`alight` 좌표 최우선 · `mapEntries` 숙소 거점 포함으로 경로/`◀▶`/재생 연동) · `TransportPopover.tsx`(`ensureCoords` 숙소 주소 지오코딩 캐시) |
| header-trail-toggle-moves | 다음 판(미정) | 적용 | 2026-12-24 | `public/icons.svg`(`i-trail` 꼬불꼬불 점선+목적지 핀) · `HeaderBar.tsx`(`movesToggle`) · `App.tsx`(플랜 화면 헤더에서 `showMoves` 원클릭 토글 + 토스트) |
| transit-sheet-6modes-and-walk-osrm | 다음 판(미정) | 적용 | 2026-12-24 | `TransportPopover.tsx`(말풍선 → `BottomSheet` 6종 수단 서랍: 도보·자차·대중교통·KTX·기차·비행기·선박) · `osrmRoute.ts`(자차 `driving` + 도보 `foot` 네비게이션 라우팅) · `transitRecommend.ts`(`recommendWalk`/`recommendShip`) · `roadLegs.ts`/`mapViewport.ts`/`PlanTimeline.tsx`(도보 `roadPts`·점선·`i-steps` 연동) |
| car-osrm-route-and-byos-cache | 다음 판(미정) | 적용 | 2026-12-24 | `osrmRoute.ts`(OSRM 공개 라우팅 + Douglas-Peucker 압축 + 스냅 1.5km/우회 3배 가드 + 30s 쿨다운) · `types/plan.ts`(`TransitInfo.roadPts`) · `transitRecommend.ts`(`recommendCar` `roadPts` BYOS 저장) · `roadLegs.ts`/`mapViewport.ts`(유람선·선박 구간 제외·곡선 점선·`i-ship` + `roadPts` → OSRM → `roads.ts` 3단계 폴백) · `PlanMap.tsx`/`PlanPage.tsx`(Leaflet `setLatLng` 무파괴 60fps 애니메이션 · `useMemo` 안정화) |
| map-title-move-more-and-existing-transit-edit | 다음 판(미정) | 적용 | 2026-12-24 | `PlanPage.tsx` · `PlanMap.tsx` · `PrismText.tsx`(지도 타이틀바·핀/콜아웃 현재 일정·플랜 제목 통일, flex 폭 보정) · `PlanTimeline.tsx`(이동 줄 선택 시 `i-more` 노출 통일) · `EntryDetailSheet.tsx`/`PlanPage.tsx`(이미 교통편이 입력된 방향의 `↑/↓ 교통편` 버튼 숨김) |
| timeline-bottomsheet-unified-edit-and-transit | 다음 판(미정) | 적용 | 2026-12-24 | `PlanTimeline.tsx`(`…` 메뉴 `i-edit` 제거 · 하향 `menu`/`editor` 행 폐기) · `BottomSheet.tsx`(위로 스크롤/잡아 올리기 2단 펼침) · `EntryDetailSheet.tsx`(`i-pin` 왼쪽 `↑/↓ 교통편` · 1차 `전화번호/운영시간/휴무일/URL/메모` → 2차 상세 · 통합 `EntryForm` 편집) · `EntryForm.tsx`(`분류` 이후 `전화번호/운영시간/휴무일/URL/메모` 순 · 빈 메모 시 추천여부/메뉴명/메뉴설명 유도) |
| timeline-edit-bar-transit-skip-and-categories | 다음 판(미정) | 적용 | 2026-12-24 | `PlanTimeline.tsx`(`…` 우측 `i-edit` · 하단 바 `편집`/`↑교통편`/`↓교통편`/붉은 `삭제` 확인 · 카테고리 색 점) · `TransportPopover.tsx`(`initialDir` 2단계 생략) · `categories.ts`(UniPalette 7×3 · `farthestFirstOrder` `1,4,2,6,3,7,5`) · `EntryForm.tsx`/`EntryDetailSheet.tsx`/`SettingsPage.tsx`(카테고리 추가·편집·BYOS 동기화) |
| timeline-area-label-full-short-duration | 다음 판(미정) | 적용 | 2026-12-24 | `planFocus.ts`(최소 2단계 시·군·구 정규화/숙소 힌트 보강 · 인접 동일 지역 3단계 동·읍·면/지명 자동 승격 · 숙박·이동 제외 최장 체류 대표 선정) · `PlanTimeline.tsx`(가용 높이 적응형 `상위·세부`/`세부` 표시) |
| address-input-search-standard | 다음 판(미정) | 적용 | 2026-12-24 | `addressSearch.ts`(Kakao 우편번호 공식 CDN `t1.kakaocdn.net` · `kakao?.Postcode ?? daum?.Postcode` · 도로명/지번 선택 · 영문 주소 자동 입력 · 해외 Nominatim)를 `StayForm.tsx` · `EntryForm.tsx` · `ScenarioSheet.tsx` 전체 주소 입력 칸에 적용 |
| stay-form-preset-fav-choseong-and-settings-sync | 다음 판(미정) | 적용 | 2026-12-23 | `stayHistory.ts`(이전 숙소 수집 · 한글 초성 검색 · 즐겨찾기 ★) · `StayForm.tsx`(`상호명(별명)` · 드롭다운 · ★ 토글) · `byosSettings.ts` · `byosStorage.ts`(`iseohyun-data/settings/plans.settings.json` 항목별 `updatedAt` 기준 다중 기기 양방향 동기화) |
| timeline-more-menu-details-and-plan-b | 다음 판(미정) | 적용 | 2026-12-23 | `PlanTimeline.tsx`(일정 줄 클릭=선택, 제목 오른쪽 `Plan B` 배지, 선택/호버 시 오른쪽 `…` 메뉴: 지도·상세·이동수단·B·전화기) · `EntryDetailSheet.tsx`(JSON 상세 표시/편집) · `ScenarioSheet.tsx`(Plan A/B/C/D 추가·편집·삭제·확정) · `PlanPage.tsx`(지도 `[이전 → 후보 → 다음]` 시나리오 비교) · `public/icons.svg`(`i-more`·`i-phone`) |
| header-title-owner-updated-meta | 다음 판(미정) | 적용 | 2026-12-23 | `types/plan.ts`(`formatCompactUpdatedAt`/`formatPlanHeaderMeta`) · `HeaderBar.tsx` · `App.tsx` · `SharedPlanPage.tsx`: 헤더 제목 옆 괄호로 원본 소유자 이름 · 간결 업데이트 시각(해/월/일 생략, 최소 `HH:MM`) 표시 |
| drawer-shadow-content-side-only | 다음 판(미정) | 적용 | 2026-12-23 | `RightSidebar.tsx` · `RightSidebar.module.css`: 반쪽 화면(601~1279px) 덮개 패널 그림자를 본문 방향(`±12px 0 24px -8px`)으로만 드리우고 레일(`.railBox`)을 패널 그림자 위층(`z-index: calc(var(--z-drawer) + 1)`)에 배치 |
| byos-event-sync-and-list-refresh | 다음 판(미정) | 적용 | 2026-12-23 | `firebase.ts`(`localStorage` `uid` 포함 토큰 공유) · `byosStorage.ts`(`pendingCount`) · `planStore.ts`(저장 시 토큰 만료 안내 · `refreshPlansFromDrive`) · `RightSidebar.tsx`(목록 헤더 `i-refresh` 1클릭 재인증+동기화 · 배지) · `PlanPage.tsx`(누락 플랜 URL 복구 버튼) |
| map-neighbor-admin-dynamic | 다음 판(미정) | 적용 | 2026-12-22 | `services/geo-store.js`(`neighborAdmin`) · `services/geo.ts`(`loadNeighborAdmin`/`pickVisibleNeighbors`) · `RegionMap.tsx` · `styles/map.css`(`v0.7.2`): 축척 ≥ 36 px/deg · 화면 경도 폭 ≤ 24°(위도 ≤ 20°) 시 가시 이웃 나라 1단계 행정구역(대용량 > 900KB lite, 소국 adm0) 동적 수신 → `.cg-map-foreign-area`/`.cg-map-foreign-edge` 대체 + 양측 국경 ±10km `.cg-map-seam` 밀봉 |
| map-titlebar-play-hud-and-mode-mover | 다음 판(미정) | 적용 | 2026-12-22 | `MapRemote.tsx` 재생 버튼 제거, `PlanPage.tsx` `.cg-map-titlebar` 맨 오른쪽 `|`(`.cg-map-tb-sep`) 뒤 재생 버튼 배치, `RegionMap.tsx`/`PlanMap.tsx` 좌하단 `.cg-map-play-hud` 동시 재생 및 이동 수단별 선형 아이콘 마커(`i-steps`·`i-bike`·`i-bus`·`i-train`·`i-plane`·`i-car`·`i-ship`) 적용 |
| map-world-detail-and-seam | 다음 판(미정) | 적용 | 2026-12-22 | 이미 있음(`RegionMap.tsx`: `world('detail')` + `.cg-map-seam` 국경 ±10km `<mask>`) |
| map-remote-no-border | 다음 판(미정) | 적용 | 2026-12-22 | 이미 있음(`MapRemote.tsx` 표준 `.cg-map-ctl` border 0) |
| share-sheet-owner-and-mode | 다음 판(미정) | 적용 | 2026-12-22 | `ShareSheet.tsx`/`ShareSheet.module.css`: 타이틀 원본 사용자(`meta.owner` / 비로그인 `사용자: 이름없음` 로그인 유도) + 업링크 새로고침(`i-refresh`)/연결 끊기(`i-link`/`i-unlink`), 첫 항목 `공유방식`(`링크`/`파일복사`, `파일복사` 시 기간·받는 사람 숨김), 하단 100% 폭 `공유`/`취소` 버튼 |
| settings-drawer-fit-and-footer-link | 다음 판(미정) | 적용 | 2026-12-22 | `Settings.module.css` `.panel`: `max-height: calc(100dvh - var(--header-h) - 12px)` + `overflow-y: auto`, `QuickSettings.tsx` 가장 아래 단독 행 「상세 설정으로 →」(중복 버튼 없음) |
| share-sheet-and-byos-settings | 다음 판(미정) | 적용 | 2026-12-22 | `ShareSheet.tsx` 2열 폼·만든 링크 목록·이 화면 주소 + `SettingsPage.tsx` 일정·잔디 세팅 · BYOS 저장소 · BYOS JSON 입출력 |
| schedule-edit-delete-and-clean-ui | 다음 판(미정) | 적용 | 2026-12-22 | `PlanTimeline.tsx` 읽기모드 `i-edit` 제거(편집모드 전용), `PlanPage.tsx` 편집모드 하단 「일정 숨기기」·제목 재타이핑 확인 「일정 삭제」, `public/icons.svg` `i-link`/`i-unlink` 표준 원본 일치 |
| map-sidebar-and-schedule-header | 다음 판(미정) | 적용 | 2026-12-22 | 이미 있음(`RightSidebar.tsx` 플랜 목록 패널 + `HeaderBar.tsx` 일정 화면 편집 `i-edit` · 공유 `i-share` 기본 제공) |
| map-layout-modes | 다음 판(미정) | 적용 | 2026-12-22 | `settings.ts` · `SettingsParts.tsx` · `SettingsPage.tsx` · `PlanPage.tsx`: `mapLayout`(`auto`/`vertical`/`split`) · `mapVerticalOrder`(`map-first`/`plan-first`) · `mapSplitSide`(`left`/`right`) 상단·전체 설정 동기화 + 2단 보기 안쪽 하단 모서리 드래그 폭·높이 조절(더블클릭 초기화) |
| map-admin-label-avoid-omit | 다음 판(미정) | 적용 | 2026-12-22 | `RegionMap.tsx` `pickAreaLabels`: 플랜 콜아웃 배치 후 행정 지도명이 겹치면 자기 구역 경계 안에서 8방향 동심원 오프셋으로 우선 회피, 불가 시 생략 |
| byos-data-standard | 다음 판(미정) | 적용 | 2026-12-22 | 3단계 주 저장소 전환 완료(2-스텝 안전 전환): `services/byos.js`(원본 복사) · `services/byosStorage.ts`(Local-First `IndexedDB` + Google Drive `drive.file` `iseohyun-data/` 동기화 + `assets/` 자동 분리 + `shared/*.share.json` 권한 관리) · `services/planStore.ts`(BYOS 주 저장소) · `services/firestoreMigrate.ts`(기존 Firestore → BYOS 일괄 이전) · `services/byosLinkSync.ts`(실시간 링크 `rev` 비교 · `i-link`/`i-unlink` 연동/업데이트/끊김 피드백) · 비로그인 로컬 모드 개방 · `ShareSheet.tsx`(BYOS `#s/gd/`·`#s/z/`·`.plan.json` 일원화 + 파일 vs 링크 안내). 시험: `scripts/byos-test.mjs` |
| schedule-timeline-standard | 다음 판(미정) | 적용 | 2026-12-22 | 이미 있음(`PlanTimeline.tsx`: 날짜 접기/펼치기 · 2줄 SVG 트리 · 원호 갈래 전환 · `[일정 분리]`/`[일정 합체]` · 세로 지역명 · `i-pin`/`i-edit` · 날짜 그라데이션 · 인라인 편집) |
| map-titlebar | 다음 판(미정) | 적용 | 2026-12-22 | `PlanPage.tsx` 지도 카드 상단에 `.cg-map-titlebar`(이전/다음 + 현재 일정) 배치, `mapShowTitlebar`(기본 true) 상단 · 전체 설정 동기화 |
| settings-back-undo-icon | 다음 판(미정) | 적용 | 2026-12-22 | `HeaderBar.tsx` · `HeaderBar.module.css`: 설정 화면에서 상단 `i-gear` 생략, 이전 화면이 세팅이 아니면 `i-undo` 아이콘 버튼 + `headerBackPulse` 은근한 깜빡임(`prefers-reduced-motion` 존중) |
| map-saved-data-table | 다음 판(미정) | 적용 | 2026-12-22 | `MapPrefetch.tsx` `SavedMapData`: 나라별 행 × `행정지도` · `도로정보` 2열 표, `용량 (v버전)` + 개별 새로고침(`i-refresh`) · 삭제(`i-trash`) 아이콘 버튼 |
| map-layer-view-sync | 다음 판(미정) | 적용 | 2026-12-22 | `PlanPage.tsx` `switchMapMode`, `RegionMap.tsx`, `PlanMap.tsx`, `leafletBase.ts`(`zoomSnap: 0`): 행정구역도 ↔ 거리 지도 전환 시 중심 좌표 · 1°당 화면 px 축척 양방향 동기화 |
| map-day-legend | 다음 판(미정) | 적용 | 2026-12-22 | `mapViewport.ts` `DAY_COLORS`/`buildRouteDays`, `RegionMap.tsx`, `PlanMap.tsx`: `.cg-map-legend`에 `1일차` · `2일차`… 일차별 구분 색 · 클릭 강조 연동 |
| map-dynamic-roads-threshold | 다음 판(미정) | 적용 | 2026-12-22 | `RegionMap.tsx`: `ROAD_MIN_PX_PER_DEG = 260` 미만 축소 시 도로 표시 · 타일 요청 중단, 이동·확대 시 가시 영역(+반 화면) 1°×1° 칸 동적 로딩 |
| map-settings-plans-ui | 다음 판(미정) | 적용 | 2026-12-22 | 이미 있음(`SettingsPage.tsx` · `SettingsParts.tsx` · `MapPrefetch.tsx`: 바다색 스와치+240×80 SVG 미리보기 · 미리 받기 세그먼트 · 저장 자료 · 기본 지도 앱 마크에 애플 지도 `A` 추가) |
| map-zindex-isolation | 다음 판(미정) | 적용 | 2026-12-22 | 공유 `map.css` 적용(`.cg-map-card`/`.cg-map-body`/`.cg-map-api` `isolation: isolate`, 내부 z-index `10~30 < --z-header: 60`), 앱 CSS의 `z-index: 500`/`900` 제거 |
| map-callouts-and-settings-sync | 다음 판(미정) | 적용 | 2026-12-22 | `callouts.ts` + `.cg-map-leader`, `RegionMap.tsx` 실제 `1 / ppu` 축척 보정 + `mapFontScale`, `PlanMap.tsx` `--map-font-scale`, 상단 설정 전 항목을 `SettingsPage.tsx`와 동기화 |
| map-viewport-cull | 다음 판(미정) | 적용 | 2026-12-22 | `RegionMap.tsx`: `clientWidth × clientHeight` 기반 가시 영역 컬링 + `ResizeObserver` 재그리기, `MIN_ZOOM = 0.06` 축소 확장 및 세계지도(`world/lite`) 주변국 표시 |
| map-display-standard | 다음 판(미정) | 적용 | 2026-12-22 | 공유 `map.css` 복사(`main.tsx` 로드, `layout-test.mjs` 등록), `MapRemote.tsx` 표준 순서(잠금 → 크게보기 → 구분선 → 초기화 → `i-layers` 즉시 전환 → `i-gear` 원형 `0`/`1`/`2` 도로 버튼·범례 → 구분선 → 재생), 지도 출처·라이선스 `OpenSourcePage.tsx` 이관 |
| year-view-settings | 다음 판(미정) | 적용 | 2026-12-22 | `HistoryGraph.tsx` · `SettingsParts.tsx`: `yearShowWeekday`/`yearShowMonthUnit`/`yearShowHoliday` 상단·전체 설정 동기화, 전체·반화면 1~12월 한 줄 무스크롤 · 모바일(600px 이하) 1~6월/7~12월 2줄 분할 |
| share-opt-in | 다음 판(미정) | 적용 | 2026-12-22 | `HeaderBar.tsx` `showShare` 기본 숨김, `App.tsx`에서 내 플랜 · 공유받은 플랜 화면에서만 노출 |
| menu-mobile-only-and-search-pos | 다음 판(미정) | 적용 | 2026-12-22 | `HeaderBar.tsx` `.cg-menu-btn` 모바일(600px 이하) 전용 노출 + `HeaderBar.module.css` 601px 이상 숨김 보정(검색 아이콘 없음) |
| drawer-resize-swipe | 다음 판(미정) | 적용 | 2026-12-22 | `RightSidebar.tsx` `.cg-resizer` 드래그 폭 조절(`--panel-w`, `panelWidth` 180~480px 기억, 모바일 폭 자동 제한) + `services/drawerSwipe.ts` 좌·우 가장자리 스와이프 여닫기 |
| rail-top-home | 다음 판(미정) | 적용 | 2026-12-22 | `RightSidebar.tsx` 레일 최상단에 앱 대표 아이콘(`/favicon.svg`) → 홈 이동 |
| qna-page | 다음 판(미정) | 적용 | 2026-12-22 | `QnaPage.tsx`/`QnaPage.module.css`: Q/A 원형 배지 · 접기/펼치기 · 실시간 검색, 정보 서랍 › 도움말 › QnA 연결 |
| no-dup-page-title | 다음 판(미정) | 적용 | 2026-12-22 | `SettingsPage` · `AboutPage` · `OpenSourcePage` · `HelpPage` · `QnaPage` · `LoginPage` · `PlanPage`(새 플랜) 본문 상단 중복 `h2` 제거 |
| settings-sections | 다음 판(미정) | 적용 | 2026-12-22 | `SettingsPage.tsx`/`Settings.module.css`: 번호·테두리 없는 접기/펼치기 섹션(`기본세팅` · `지도세팅` · `일정 · 잔디 세팅` · `기타`), `theme-icon.css` 아이콘 전용, 누적 글자 크기(`textScale`), 글꼴 `기본`/`고딕`/`명조`, 단축키 제거, 세팅 화면 헤더 `i-gear` 생략 |
| rail-bottom | 다음 판(미정) | 적용 | 2026-12-22 | `RightSidebar.tsx`: 레일 하단 `설정(i-gear)` · `로그인(i-user/썸네일/G배지)` · `정보(i-info)` 3종, 로그인 패널 `<hr>` 아래 추가 서비스, 정보 패널(사이트 소개 · 사용된 오픈소스 · 도움말 · 하단 버전 클릭 수동 확인) |
| rail-side | 다음 판(미정) | 적용 | 2026-12-22 | `services/settings.ts` `railSide`(Plans 계열 기본 `right`), 전체 설정 「레일 위치」(왼쪽·오른쪽), `.cg-shell[data-side]` 연동(`shell.css` 최신본) |
| series | v0.7.0 | 적용 | 2026-12-21 | 옛 계열 기록 `mobile-common-gui.md`(그 전 `plans-common-gui.md`)를 이 파일의 「계열」 · 「계열 항목」으로 합치고 지움. 견본 앱이라는 문구도 뺌(견본 앱 없음) |
| screen-axis | v0.7.0 | 적용 | 2026-12-21 | `BP`를 `phone 600` · `full 1280`(+ `homeSide 900`)으로. 칸은 `services/axis.ts`의 `useAxis`. 「좁은 화면」(narrow-no-box · 여백 · 표 한 줄) 경계를 모두 600px로(예전 960 · 560을 합침). `scripts/layout-test.mjs`가 CSS 숫자를 세 칸 경계로 봄 |
| shared-files | v0.7.0 | 적용 | 2026-12-21 | `src/styles/`에 tokens.css · shell.css · theme-icon.css · icon-roles.json · plans-icon-roles.json을 원본 그대로. 앱이 tokens.css에 더했던 값(강조색 초록 · 위험색 · 일본어 글꼴)은 `app-tokens.css`로 옮김. 레일 · 패널 · 헤더 · 본문은 `cg-` 클래스(`App.tsx` · `RightSidebar.tsx` · `HeaderBar.tsx`), 앱 모듈 css에는 더하는 것만 |
| icon-roles | v0.7.0 | 적용 | 2026-12-21 | 로그인 전 계정 `i-login` → `i-user`, 레일의 설정 페이지 `i-sliders` → `i-gear` |
| check-app | v0.7.0 | 적용 | 2026-12-21 | 배포 워크플로(`deploy.yml`)가 빌드 전에 공개본 `check-app.mjs`를 받아 돌림. 오류면 배포하지 않음 |
| docs-standard | v0.6.6 | 보류 | 2026-12-22 | 이번에도 화면/기능 동기화만. 다음에 docs 구성 · CHANGELOG와 함께 다시 물음 |
| rail-icon-only | v0.6.7 | 적용 | 2026-12-21 | 이미 아이콘만(`RightSidebar.tsx`, 이름은 `title` · `aria-label`).  |
| update-notice | v0.5.6 | 적용 안 함 | 2026-12-19 | 틀 단계. 빌드 표시는 파일 이름에 넣어 둠. 저절로 알리는 띠 대신 문서 정보 제목 줄에 「새 업데이트 확인」 단추(누를 때만 같은 방법으로 견줌, 2026-12-18). 적용 안 함: 서비스 워커가 화면 파일을 네트워크 먼저 받아 연결이 있으면 늘 새 판(2026-12-19) |
| install | v0.5.6 | 적용 | 2026-12-19 | 매니페스트 · 아이콘 3종(192 · 512 · maskable 512) · `<head>` 연결. 서비스 워커(`public/sw.js`)는 화면 파일 · 글꼴을 네트워크 먼저, 통신이 없으면 저장본. 레일 맨 아래 「앱 설치」 |
| theme-icon | v0.6.5 | 적용 | 2026-12-19 | 공유 파일을 `src/styles/theme-icon.css`로 그대로 복사(고치지 않음, `main.tsx`에서 불러옴). `SettingsParts.tsx`의 `ThemeIcons`를 현재 화면 설정 판 · 설정 페이지가 같이 씀. 사용자 테마는 `--theme-ring`(바탕 밝기) · `--theme-core`(강조색). 크기는 위 「다르게 한 것」. v0.6.0 ~ v0.6.4에 아직 묻지 않은 항목이 있어 확인한 판은 그대로 둠 |
| toast | v0.6.5 | 적용 | 2026-12-19 | 헤더의 `Toast`(`services/toast.ts`의 `showToast`로 띄움, 서랍 · 판 위). 바꾼 테마와 주소 복사 · 공유 결과. 현재 화면 설정 판의 사용자 테마 안내 줄은 토스트로 옮김 |
| report-card-narrow | v0.6.5 | 해당 없음 | 2026-12-19 | 「보고서」 항목 카드 없음 |
| narrow-no-box | v0.6.5 | 적용 | 2026-12-19 | 모바일(600px 이하, 2026-12-21 `screen-axis` 전에는 960px)에서 카드(문서 정보 등) · 플랜 목록 묶음 · 히스토리 그래프 · 공유 화면 안내 줄 · 출처 줄 · 가까운 역 상자 · 사용자 테마 · 직접 바다 상자의 테두리 · 바탕 · 여백을 걷음(갈라 보여야 하는 곳은 위아래 선만). 지도 · 미리 보기 그림 · 검색 결과 · 서랍 · 판은 그대로 |
| theme-set-2 | v0.6.4 | 적용 | 2026-12-18 | 이 앱이 먼저 만든 테마(고대비 · 브라운 · 골드 · 퍼플 · 아이보리 · 핑크). 강조색 설정의 「기본(테마)」이 `--accent-theme`을 따름 |
| custom-theme | v0.6.4 | 적용 | 2026-12-18 | 설정 페이지의 테마 아래에 세 색 편집(`ThemeEditor`). 어두운 테마에만 쓰는 규칙이 없어 `data-tone`은 붙이지 않음 |
| sea-pick | v0.6.4 | 적용 | 2026-12-19 | 설정 페이지 「지도 바다」(`SeaPicker`), 설정 값 `sea` · `customSea`, 적용은 `settings.ts`의 `applyLook` |
| map-sea | v0.6.4 | 적용 | 2026-12-19 | 행정경계 지도 `.body`의 바탕. 사용자 테마의 바다는 `themeColors.ts`의 `fitSea`. 바다를 건너는 이동선 테두리는 `RegionMap.module.css`의 `.segCase` |
| map-edge | v0.6.4 | 적용 | 2026-12-18 | 행정경계 지도 `.area`의 경계선 |
| alert-dark | v0.6.4 | 적용 | 2026-12-19 | 경고 글자 · 두 지도의 재생 표시. 알림 색에 흰 글자를 얹는 곳은 없음(거리 지도 번호 표시의 글자는 표면색). 거리 지도(밝은 조각) 위 재생 경로 선(`MapMarks.module.css`의 `.route.played` · `.route.now`)은 `--map-alert`(아래 `map-alert`) |
| map-alert | v0.6.4 | 적용 | 2026-12-19 | 거리 지도 위 재생 경로 선(`MapMarks.module.css`의 `.route.played` · `.route.now`). 바탕이 어두운 사용자 테마는 `themeColors.ts`가 `#d32f2f`를 넣음 |
| map-data | v0.6.4 | 적용 | 2026-12-19 | 경계 · 세계지도 · 큰길을 앱에 넣지 않고 지도 자료 저장소(Pages)에서 받음(`geo.ts`, 받기 모듈 `geo-store.js`). 일본 경계 · 큰길 출처는 지도 아래 · 행정경계 오른쪽 아래. 한국 경계 출처(`KOREA_GEO_CREDIT`)도 국내 경계를 그린 지도의 오른쪽 아래(범례 아래)에 적고, 좁은 폰(560px 이하, `BP.phone`)에서는 지도에서 숨겨 문서 정보에만 둠 |
| map-source | v0.6.4 | 적용 | 2026-12-19 | 저장소 주소는 `geo.ts`의 `GEO_BASE` 한 곳. 자료 목록 `catalog.json`의 판 · `hash` · 크기 · gzip 크기로 받을 파일과 「약 N」을 셈. 원본으로 자료를 만드는 도구는 모두 지도 자료 저장소에 있고(일본 경계 `tools/build-jp.mjs` · 큰길 `tools/build-roads.mjs` 등), 앱 저장소에는 받는 코드만 둠 |
| map-download | v0.6.4 | 적용 | 2026-12-19 | 지금 그릴 것은 바로 받음. 미리 받기는 `mapPrefetch.ts`(앞으로 30일 안에 일정이 있는 플랜), 연결 종류를 모르는 휴대폰은 한 번 묻기(`PrefetchAsk`), 「지금 받기 · 약 N」은 home 지도 아래 · 설정(`PrefetchNow`), 플랜 화면은 그 플랜이 미리 받기 대상(앞으로 30일 안 · 진행 중)일 때만 지도 아래(사용자 결정 2026-12-19, 누르면 home과 같이 남은 것 전체) |
| map-prefetch-setting | v0.6.4 | 적용 | 2026-12-19 | 설정 페이지 「지도 바다」 아래 「지도 미리 받기」 · 「저장한 지도 자료」(`MapPrefetch.tsx`). 설정 값 `mapPrefetch`(`wifi` · `always` · `never` · 정하지 않음 `null`) |
| map-bg | v0.6.4 | 적용 | 2026-12-19 | 거리 지도 상자(`MapMarks.module.css`의 `.box` · `.boxTall` · `.boxLarge`)의 바탕 |
| icon-change | v0.6.3 | 적용 | 2026-12-19 | 아이콘은 처음부터 이 앱 그림. 매니페스트 · `<head>`의 아이콘 주소에 `?v=2`. 변경 이력의 재설치 안내는 판을 올릴 때 |
| system-bars | v0.6.2 | 적용 | 2026-12-15 | 폰 막대(iOS 투명 · Android 헤더 색), 깃발 아이콘 4종. v0.6.0 ~ v0.6.1 항목은 아직 묻지 않아 확인한 판은 그대로 둠 |
| sentence-dblclick | v0.6.1 | 해당 없음 | 2026-12-19 | 슬라이드 없음 |
| cue-circle | v0.6.1 | 해당 없음 | 2026-12-19 | 슬라이드 없음 |
| overview-screen | v0.6.0 | 적용 | 2026-12-19 | 이미 있음: home(지도 · 플랜 목록 · 히스토리)이 보기를 주소에 담아 같이 씀. 달 기준 부분은 없음(위 「다르게 한 것」) |
| year-view | v0.6.0 | 적용 | 2026-12-22 | `HistoryGraph.tsx`를 로그 스케일 5단계 밀도 잔디 · 한국 공휴일(`constants/holidays.ts`) · 오늘 강조 · 날짜 클릭 요약으로 개편(`year-view-settings` 연동) |
| schedule-layers | v0.6.0 | 해당 없음 | 2026-12-19 | 플랜 · 일정 한 종류만 다룸(공휴일 · 바깥 행사 층 없음) |
| map-zoom-pan | v0.6.0 | 적용 | 2026-12-19 | 이미 있음. 단추 · 배율 · 잠금은 위 「다르게 한 것」 |
| map-edge-drawing | v0.6.0 | 적용 | 2026-12-19 | 행정경계 지도(`RegionMap.tsx`)의 면은 채우기만, 경계선은 단계마다 한 경로로 한 겹(`regionEdges.ts`: 자료마다 위상을 한 번 계산해 공유 경계는 한 조각 · 한 번, 면도 같은 조각으로). 그릴 때 화면 1.2px로 덜고(조각 끝점은 남기고 아주 작은 섬은 점 셋) 화면(여유 20px) 밖은 뺌. 움직이는 동안은 viewBox만 바꾸고 멈추고 140ms 뒤 다시 그림(전체 보기 등 바로 건너뛰는 곳은 바로, 재생으로 옮기는 동안은 처음 · 끝을 한 번). 좌표 자리 · 이름표는 위 「다르게 한 것」. 시험은 `map-test.mjs` |
| map-tiles-prefetch | v0.6.0 | 적용 | 2026-12-19 | 큰길 1°×1° 칸을 지도 자료 저장소의 목록(`hash`)으로 받음(`roads.ts`, 받기는 `geo.ts`의 `geoStore`). 실패한 칸은 30초 동안 다시 묻지 않고 `online`이면 풂. 배경 큰길은 지도 상자에 실제로 보이는 범위 + 0.25°를 그리고, 칸은 거기서 상하좌우로 반 화면씩 넓혀 받음. 미리 받기는 `mapPrefetch.ts` |
| map-offline | v0.6.0 | 적용 | 2026-12-19 | 플랜 하나가 한 묶음(`offline.ts`): 플랜 화면 톱니의 「지도 받기(오프라인)」. 화면 파일(`plans-v1`) + 그 플랜의 지도 자료를 4개씩. 출발 7일 전 ~ 끝나는 날 하루 한 번 자동(저절로 받을 수 있을 때만), 로그아웃 · 끝난 7일 뒤 지움. 받지 않는 것: 거리 지도 그림(OSM은 대량 받기를 허용하지 않음) · 주소 검색. 플랜 자료(영수증 사진 포함)는 묶음에 넣지 않음(로그인한 기기의 Firestore 사본, 로그아웃하면 지움) |
| map-pin | v0.6.0 | 적용 | 2026-12-19 | home에서 지도와 목록이 쌓였을 때만 헤더 맨 앞(`HeaderBar`의 `mapPin`), 설정 `mapPinned`(처음 꺼짐). 이름 · 높이는 위 「다르게 한 것」 |
| container-breakpoints | v0.6.0 | 적용 | 2026-12-19 | 기준값은 `src/constants/breakpoints.ts`의 `BP`(세 칸 축 600 · 1280 · home 나란히 900, 2026-12-21 `screen-axis`). home은 본문 상자(`@container content`) 900px, 화면 틀 960px은 창 폭. 스크립트는 `ResizeObserver`로 같은 값. `scripts/layout-test.mjs`가 CSS 숫자와 `BP`를 맞춰 봄 |
| push | v0.5.7 | 해당 없음 | 2026-12-04 | 알림을 보내지 않음 |
| image-viewer | v0.5.5 | 해당 없음 | 2026-12-04 | |
| report | v0.5.5 | 해당 없음 | 2026-12-04 | |
| slide-keys | v0.5.6 | 해당 없음 | 2026-12-04 | |
| caption-lines | v0.5.7 | 해당 없음 | 2026-12-04 | |
| slide-rate-keys | v0.5.8 | 해당 없음 | 2026-12-04 | |
| speech-words | v0.5.8 | 해당 없음 | 2026-12-04 | |
| native-overlays | v0.5.9 | 해당 없음 | 2026-12-04 | |
| autoplay-scroll-end | v0.5.9 | 해당 없음 | 2026-12-04 | |
| slides-palette | v0.5.9 | 해당 없음 | 2026-12-04 | |
| item-cards | v0.5.9 | 해당 없음 | 2026-12-04 | |

## 계열 항목

| 항목 ID | 판 | 결정 | 날짜 | 메모 |
| :--- | :--- | :--- | :--- | :--- |
| series-plans | v0.3.0 | 적용 | 2026-12-21 | Common `series`와 함께: 기록 한 파일로, 주석 · 문서의 옛 이름을 Plans 계열로 |
| frame-axis | v0.3.0 | 적용 | 2026-12-21 | 전체: 오른쪽 레일 + 미는 패널(설정 `panelOpen`). 반쪽: 레일 늘 보임, 패널은 처음 닫힘 · 덮어 열림. 모바일: 오른쪽 서랍, 헤더 메뉴 아이콘은 모바일에서만 |
| rail-gear | v0.3.0 | 적용 | 2026-12-21 | 레일 설정 페이지 톱니 · 로그인 전 사람. `plans-icon-roles.json` 받음 |
| mobile-rename | v0.2.0 | 적용 | 2026-12-21 | 기록 파일을 `plans-common-gui.md`에서 옮기고 이름 · 원본 경로를 Mobile Common GUI로(v0.3.0 `series-plans`에서 이 파일로 합침) |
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
| home-stack | v0.1.4 | 적용 | 2026-12-19 | 이 앱에서 옮긴 규칙(본문 상자 900px · 지도 붙이기) |

/**
 * 배치를 바꾸는 폭 기준(WebApp Common GUI 「한눈에 보기」 「폭 기준은 한 곳에」). 숫자는 이곳에만 이름을 붙여 둔다.
 * - 화면 틀(레일 · 패널 → 서랍)과 좁은 폰은 창 폭(@media), 화면 안 부분의 배치는 그 부분이 놓인 상자 폭(@container)으로 정한다.
 * - CSS는 변수를 미디어 · 컨테이너 조건에 쓸 수 없어 숫자를 그대로 적고 옆에 이 이름을 단다(`BP.homeSide`).
 *   scripts/layout-test.mjs가 CSS의 숫자가 이 값과 맞는지 본다.
 * - 스크립트는 숫자를 다시 적지 않고 이 값을 읽는다(창 폭은 matchMedia, 상자 폭은 ResizeObserver).
 */
export const BP = {
  /** 창 폭 960px 이하: 레일 · 패널을 오른쪽 서랍으로, 본문 안 상자를 걷음(WebApp 「화면」의 화면 틀 기준) */
  frame: 960,
  /** 본문 상자(`.content`, 컨테이너 이름 content) 폭 900px 미만: home의 지도 · 플랜 목록을 나란히 두지 않고 쌓음 */
  homeSide: 900,
  /** 창 폭 560px 이하: 좁은 폰. 본문 여백을 줄이고 작은 표 · 입력 칸을 한 줄로 */
  phone: 560,
} as const;

/**
 * 이원화 버전 관리
 * - SEMVER: 정식 시맨틱 버전. 사용자가 승인할 때만 올린다.
 * - BUILD_TAG: 날짜 기반 빌드 표시(YYYYMMDDvN). 고쳐서 빌드할 때마다 올린다.
 *   vite.config.ts가 이 값을 번들 파일 이름에 넣어 캐시를 갱신한다.
 */
export const SEMVER = '0.1.0';
export const BUILD_TAG = '20261211v12';
export const APP_VERSION_DISPLAY = `v${SEMVER} (${BUILD_TAG})`;

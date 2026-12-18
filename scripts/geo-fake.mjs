/**
 * 시험용 지도 자료 저장소: 옆 폴더의 geo 저장소(다른 곳이면 환경 변수 GEO_DIR)를 앱의 자료 저장소 주소(GEO_BASE)에 있는
 * 서버처럼 읽는다. 네트워크 없이 앱과 같은 길(catalog.json → 묶음 목록 → 파일 ?v=<hash> → hash 맞추기)을 지난다.
 * map-test · region-test · road-test가 함께 쓴다.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 지도 자료 저장소 폴더. catalog.json이 없으면 null(그 시험은 건너뛴다) */
export function findGeoDir() {
  const dir = process.env.GEO_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'geo');
  return existsSync(join(dir, 'catalog.json')) ? dir : null;
}

/** 자료 저장소가 없어 건너뛸 때 알리는 글 */
export const skipNote = (what) =>
  `건너뜀 · ${what}: 지도 자료 저장소(geo)를 찾지 못했습니다. plans 옆 폴더에 두거나 환경 변수 GEO_DIR로 그 폴더를 알려 주세요.`;

/**
 * dir을 base 주소의 서버처럼 읽는 가짜 fetch를 가진 것.
 * log: 받은 경로(?v= 포함) · offline: 연결 없음 · broken: 내용이 바뀐 파일처럼 돌려줄 경로
 */
export function geoServer(dir, base) {
  const s = { log: [], offline: false, broken: new Set() };
  const basePath = new URL(base).pathname;
  s.fetch = async (url) => {
    if (s.offline) throw new TypeError('Failed to fetch');
    const href = String(url);
    if (!href.startsWith(base)) return new Response('not found', { status: 404 });
    const u = new URL(href);
    const rel = decodeURIComponent(u.pathname.slice(basePath.length));
    s.log.push(rel + u.search);
    const file = join(dir, rel);
    if (!existsSync(file)) return new Response('not found', { status: 404 });
    return new Response(s.broken.has(rel) ? '{"type":"FeatureCollection","features":[]}' : readFileSync(file), { status: 200 });
  };
  return s;
}

/** 자료 저장소의 JSON 파일 하나(시험에서 기대값을 셀 때) */
export const readGeoJson = (dir, rel) => JSON.parse(readFileSync(join(dir, rel), 'utf8'));

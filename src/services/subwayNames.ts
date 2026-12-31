/**
 * 도시철도 노선 이름 다듬기 · 역 두 곳이 같은 지하철 노선인지(화면에 기대지 않는 셈).
 */
import type { TransitSubwayLine } from './transit';

/** 일본 지하철 노선 한국어 이름(노선 이름의 끝부분으로 찾는다) */
const LINE_KO: Record<string, string> = {
  空港線: '구코선', 箱崎線: '하코자키선', 七隈線: '나나쿠마선',
  御堂筋線: '미도스지선', 谷町線: '다니마치선', 四つ橋線: '요쓰바시선', 中央線: '주오선', 千日前線: '센니치마에선', 堺筋線: '사카이스지선', 長堀鶴見緑地線: '나가호리쓰루미료쿠치선', 今里筋線: '이마자토스지선',
  銀座線: '긴자선', 丸ノ内線: '마루노우치선', 日比谷線: '히비야선', 東西線: '도자이선', 千代田線: '지요다선', 有楽町線: '유라쿠초선', 半蔵門線: '한조몬선', 南北線: '난보쿠선', 副都心線: '후쿠토신선',
  浅草線: '아사쿠사선', 三田線: '미타선', 新宿線: '신주쿠선', 大江戸線: '오에도선',
  東山線: '히가시야마선', 名城線: '메이조선', 名港線: '메이코선', 鶴舞線: '쓰루마이선', 桜通線: '사쿠라도리선', 上飯田線: '가미이다선',
  東豊線: '도호선', 烏丸線: '가라스마선', 海岸線: '가이간선', 西神: '세이신 · 야마테선', ブルーライン: '블루라인', グリーンライン: '그린라인',
};

/** 여러 회사를 잇는 직통 운행 · 급행은 노선이 아니다 */
const THROUGH = /直通|快特|準急|S-Train|バイパス|bypass|思考線|⇔|<=>.*<=>/i;
export const isThroughService = (name: string) => THROUGH.test(name);

/** 노선 이름: 일본은 한국어 이름, 모르는 것은 운영사와 괄호만 뗀 원래 이름 */
export function subwayLineLabel(name: string): string {
  const s = name.normalize('NFKC').replace(/\s*\([^)]*\)/g, '').trim();
  if (/Fukutoshin/i.test(s)) return LINE_KO.副都心線;
  const hit = Object.keys(LINE_KO).find((k) => s.includes(k));
  if (hit) return LINE_KO[hit];
  return s.replace(/^(수도권 전철|부산 도시철도|대구 도시철도|광주 도시철도|대전 도시철도)\s*/, '');
}

/** 두 역이 함께 있는 지하철 노선(모노레일 · 경전철 · 직통 운행은 뺌) */
export function sharedSubwayLine(
  a: string[] | undefined,
  b: string[] | undefined,
  lines: Map<string, TransitSubwayLine>,
): TransitSubwayLine | undefined {
  return (a ?? [])
    .filter((id) => b?.includes(id))
    .map((id) => lines.get(id))
    .find((l) => l?.type === 'subway' && !isThroughService(l.name));
}

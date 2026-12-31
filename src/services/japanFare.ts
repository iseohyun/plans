/**
 * 일본 철도 예상 요금 — 회사가 공개한 요금표의 숫자로 셈한다(어른 한 명, 교통카드 할인 · 패스 없음).
 * - 지금 셈하는 곳은 JR규슈(신칸센 빼고)와 오사카 메트로뿐. 나머지는 「요금 모름」으로 둔다(짐작한 값을 보이지 않는다).
 * - 거리는 받은 선로 길이로 잰다. 영업 거리와 조금 다르므로 요금 구간의 경계 가까이면 두 값(범위)으로 보인다.
 * - 요금표가 바뀌면 숫자와 checkedOn을 함께 고친다. 회사 문서 자체는 저장소에 넣지 않는다.
 */
import type { MoveFare, MoveFarePart, TransitRailLeg } from '../types/plan';

export const FARE_SOURCES = {
  jrkyushu: { name: 'JR규슈 요금표', since: '2025-04-01', checkedOn: '2026-12-31', url: 'https://www.jrkyushu.co.jp/railway/ticket/' },
  osakametro: { name: '오사카 메트로 요금표', since: '2026-10-01', checkedOn: '2026-12-31', url: 'https://subway.osakametro.co.jp/guide/fare/fare/price.php' },
} as const;

type Pt = { lat: number; lng: number };
type Band = ReadonlyArray<readonly [number, number]>;

/** 요금 계산에 쓰는 열차 하나: 선로 좌표는 줄이기 전의 것 */
export interface FareLeg {
  agency: string;
  /** 원래 열차 이름(ソニック13号) */
  train: string;
  highspeed: boolean;
  /** 타는 역 · 지나는 역 · 내리는 역(차례대로, 원래 이름) */
  stops: Array<Pt & { name: string }>;
  track: Pt[];
}

/* ---------- 요금표 ---------- */

/** JR규슈 여객운임(간선): [몇 km까지, 엔] */
const JR_BASE: Band = [
  [3, 200], [6, 240], [10, 270], [15, 340], [20, 450], [25, 560], [30, 660], [35, 760], [40, 870], [45, 990], [50, 1090],
  [60, 1300], [70, 1510], [80, 1730], [90, 1930], [100, 2130], [120, 2420], [140, 2860], [160, 3300], [180, 3740], [200, 4180],
  [220, 4510], [240, 4950], [260, 5390], [280, 5830], [300, 6270], [320, 6600], [340, 6820], [360, 7150], [380, 7480], [400, 7700],
];
/** 지방교통선만 탈 때의 특정운임: 「환산 거리,실제 거리」 → 엔 */
const JR_LOCAL_PAIR: Record<string, number> = {
  '4,3': 210, '17,15': 360, '26,23': 580, '31,28': 700, '36,32': 840, '41,37': 940, '46,41': 1070, '51,46': 1170, '61,55': 1380,
  '71,64': 1610, '81,73': 1730, '91,82': 1950, '101,91': 2130, '141,128': 3150, '161,146': 3580, '181,164': 4120,
};
const JR_LOCAL_ONE: Record<number, number> = { 11: 320, 16: 360, 21: 470, 22: 470, 121: 2670 };
const JR_MIXED_PAIR: Record<string, number> = { '4,3': 210, '11,10': 320 };
/** JR규슈 특급요금(지정석, 보통 때) */
const JR_EXPRESS: Band = [[25, 1030], [50, 1280], [75, 1530], [100, 1730], [150, 2330], [200, 2730], [300, 2930], [400, 3130]];
/** 자유석은 지정석보다 이만큼 싸다 */
const FREE_SEAT_OFF = 530;
/** 관광열차 지정석에 더하는 돈. 모두 지정석이다 */
const SCENIC = /^(ゆふいんの森|海幸山幸|あそぼーい|A列車で行こう|指宿のたまて箱|ふたつ星)/;
const SCENIC_ADD = 500;
/** 특실만 있거나 요금이 따로인 열차 */
const SPECIAL = /^(36ぷらす|かんぱち|いちろく|或る列車)/;
/** 전국 요금표를 쓰는 특급이 아닌, 번호가 붙은 쾌속 */
const NOT_EXPRESS = /快速|シーサイドライナー/;
const AIRPORT_LINE_ADD = 130;

/** 오사카 메트로: [몇 km까지, 엔] */
const OSAKA_BASE: Band = [[3, 190], [7, 240], [13, 290], [19, 340], [60, 390]];

/* ---------- 역 묶음 ---------- */

/** 역 이름 맞추기: 「(福岡県)」 같은 꼬리표와 글자 모양 차이를 없앤다 */
const nameKey = (s: string) => s.normalize('NFKC').replace(/\(.*$/, '').replace(/[ヶヵ]/g, 'ケ').trim();
const names = (text: string) => new Set(text.split(' '));

/** JR규슈의 지방교통선. 이 구간은 거리를 1.1배로 친다 */
const LOCAL_LINES = [
  '若松 藤ノ木 奥洞海 二島 本城 折尾 東水巻 中間 筑前垣生 鞍手 筑前植木 新入 直方 勝野 小竹 鯰田 浦田 新飯塚 飯塚 天道 桂川 上穂波 筑前内野 筑前山家 原田',
  '新飯塚 上三緒 下鴨生 筑前庄内 船尾 田川後藤寺',
  '西戸崎 海ノ中道 雁ノ巣 奈多 和白 香椎 香椎神宮 舞松原 土井 伊賀 長者原 酒殿 須恵 須恵中央 新原 宇美',
  '久保田 小城 東多久 中多久 多久 厳木 岩屋 相知 本牟田部 山本 鬼塚 唐津 西唐津',
  '早岐 ハウステンボス 南風崎 小串郷 川棚 彼杵 千綿 松原 大村車両基地 竹松 新大村 諏訪 大村 岩松 諫早',
  '城野 石田 志井公園 志井 石原町 呼野 採銅所 香春 一本松 田川伊田 田川後藤寺 池尻 豊前川崎 西添田 添田',
  '久留米 久留米高校前 南久留米 久留米大学前 御井 善導寺 筑後草野 田主丸 筑後吉井 うきは 筑後大石 夜明 光岡 日田 豊後三芳 豊後中川 天ケ瀬 杉河内 北山田 豊後森 恵良 引治 豊後中村 野矢 由布院 南由布 湯平 庄内 天神山 小野屋 鬼瀬 向之原 豊後国分 賀来 南大分 古国府 大分',
  '熊本 平成 南熊本 新水前寺 水前寺 東海学園前 竜田口 武蔵塚 光の森 三里木 原水 肥後大津 瀬田 立野 赤水 市ノ川 内牧 阿蘇 いこいの村 宮地 波野 滝水 豊後荻 玉来 豊後竹田 朝地 緒方 豊後清川 三重町 菅尾 犬飼 竹中 中判田 大分大学前 敷戸 滝尾 大分',
  '宇土 緑川 住吉 肥後長浜 網田 赤瀬 石打ダム 波多浦 三角',
  '吉松 栗野 大隅横川 植村 霧島温泉 嘉例川 中福良 表木山 日当山 隼人',
  '鹿児島中央 郡元 南鹿児島 宇宿 谷山 慈眼寺 坂之上 五位野 平川 瀬々串 中名 喜入 前之浜 生見 薩摩今和泉 宮ケ浜 二月田 指宿 山川 大山 西大山 薩摩川尻 東開聞 開聞 入野 頴娃 西頴娃 御領 石垣 水成川 頴娃大川 松ケ浦 薩摩塩屋 白沢 薩摩板敷 枕崎',
  '南宮崎 田吉 南方 木花 運動公園 曽山寺 子供の国 青島 折生迫 内海 小内海 伊比井 北郷 内之田 飫肥 日南 油津 大堂津 南郷 谷之口 榎原 日向大束 日向北方 串間 福島今町 福島高松 大隅夏井 志布志',
  '都城 日向庄内 谷頭 万ケ塚 東高崎 高崎新田 日向前田 高原 広原 小林 西小林 えびの飯野 えびの上江 えびの 京町温泉 鶴丸 吉松',
].map(names);

/** 특급요금이 따로 정해진 구간(정차역끼리): 25km를 넘을 때 지정석 1,130엔 */
const EXPRESS_1130 = [
  names('門司港 門司 小倉 下曽根 西小倉 戸畑 八幡 黒崎 折尾 遠賀川 赤間 東郷 福間 古賀 香椎 千早 吉塚 博多'),
  names('吉松 栗野 大隅横川 霧島温泉 嘉例川 霧島神宮 国分 隼人 加治木 帖佐 重富 鹿児島 鹿児島中央'),
  names('宮崎 南宮崎 子供の国 青島 北郷 飫肥 日南 油津 南郷'),
];
/** 거리와 상관없이 지정석 1,030엔 */
const EXPRESS_1030 = [
  names('国分 隼人 加治木 帖佐 重富 鹿児島 鹿児島中央'),
  names('霧島神宮 国分 隼人 加治木 帖佐 重富'),
  names('吉松 栗野 大隅横川 霧島温泉 嘉例川 隼人'),
  names('博多 吉塚'),
  names('桂川 飯塚 新飯塚 直方'),
];
/** 博多~直方(篠栗線 · 筑豊本線) */
const HAKATA_NOGATA = names('博多 吉塚 長者原 篠栗 桂川 飯塚 新飯塚 直方');

/** JR 열차가 후쿠오카 지하철 안까지 들어가면 요금이 두 회사로 나뉜다(셈하지 않음) */
const FUKUOKA_SUBWAY = names('福岡空港 東比恵 祇園 中洲川端 天神 赤坂 大濠公園 唐人町 西新 藤崎 室見');
/** JR서일본 */
const JR_WEST = names('下関 新下関 博多南');

/** 오사카 메트로의 역(夢洲은 요금을 더 받아 뺌). 이 밖의 역까지 가면 다른 회사 선로다 */
const OSAKA = names(
  '江坂 東三国 新大阪 西中島南方 中津 梅田 淀屋橋 本町 心斎橋 なんば 大国町 動物園前 天王寺 昭和町 西田辺 長居 あびこ 我孫子 北花田 新金岡 なかもず ' +
  '大日 守口 太子橋今市 千林大宮 関目高殿 野江内代 都島 天神橋筋六丁目 中崎町 東梅田 南森町 天満橋 谷町四丁目 谷町六丁目 谷町九丁目 四天王寺前夕陽ケ丘 阿倍野 文の里 田辺 駒川中野 平野 喜連瓜破 出戸 長原 八尾南 ' +
  '西梅田 肥後橋 四ツ橋 花園町 岸里 玉出 北加賀屋 住之江公園 コスモスクエア 大阪港 朝潮橋 弁天町 九条 阿波座 堺筋本町 森ノ宮 緑橋 深江橋 高井田 長田 ' +
  '野田阪神 玉川 西長堀 桜川 日本橋 鶴橋 今里 新深江 小路 北巽 南巽 扇町 北浜 長堀橋 恵美須町 天下茶屋 大正 ドーム前千代崎 西大橋 松屋町 玉造 大阪ビジネスパーク 京橋 蒲生四丁目 今福鶴見 横堤 鶴見緑地 門真南 ' +
  '井高野 瑞光四丁目 だいどう豊里 清水 新森古市 関目成育 鴫野 トレードセンター前 中ふ頭 ポートタウン西 ポートタウン東 フェリーターミナル 南港東 南港口 平林',
);

/* ---------- 거리 ---------- */

function km(a: Pt, b: Pt): number {
  const k = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * k) / 2) ** 2 + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(((b.lng - a.lng) * k) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** 전체 길이와, 그 가운데 지방교통선 길이(km) */
function legKm(leg: FareLeg): { total: number; local: number } {
  const along = [0];
  for (let i = 1; i < leg.track.length; i++) along.push(along[i - 1] + km(leg.track[i - 1], leg.track[i]));
  const total = along[along.length - 1];
  let local = 0;
  let from = 0;
  for (let s = 1; s < leg.stops.length; s++) {
    let to = leg.track.length - 1;
    // 같은 곳을 다시 지나는 선로(스위치백)가 있어 앞에서 찾은 자리 뒤에서만 가장 가까운 점을 고른다
    if (s < leg.stops.length - 1) {
      to = from;
      let best = Infinity;
      for (let i = from; i < leg.track.length; i++) {
        const d = km(leg.track[i], leg.stops[s]);
        if (d < best) { best = d; to = i; }
      }
    }
    const [a, b] = [nameKey(leg.stops[s - 1].name), nameKey(leg.stops[s].name)];
    if (LOCAL_LINES.some((l) => l.has(a) && l.has(b))) local += along[to] - along[from];
    from = to;
  }
  return { total, local };
}

const band = (t: Band, k: number): number | null => t.find(([up]) => k <= up)?.[1] ?? null;
/** 선로 길이로 잰 거리가 영업 거리와 다를 수 있는 폭(km) */
const slack = (k: number) => Math.max(0.15, k * 0.005);
const spread = (k: number) => [k, k - slack(k), k + slack(k)].map((x) => Math.max(0.1, x));

type Range = [yen: number, max: number, mid: number];
function range(values: Array<number | null>): Range | null {
  if (values.some((v) => v === null)) return null;
  const v = values as number[];
  return [Math.min(...v), Math.max(...v), v[0]];
}

/* ---------- 회사별 ---------- */

type Company = 'jrkyushu' | 'osakametro';

function companyOf(leg: FareLeg): Company | null {
  if (leg.highspeed || leg.track.length < 2) return null;
  const keys = leg.stops.map((s) => nameKey(s.name));
  if (/Osaka Metro|大阪市高速電気軌道|大阪メトロ/i.test(leg.agency)) return keys.every((k) => OSAKA.has(k)) ? 'osakametro' : null;
  if (!/^JR$|JR九州|九州旅客鉄道|JR Kyushu/i.test(leg.agency.trim())) return null;
  const inKyushu = leg.stops.every((s) => s.lng > 129.3 && ((s.lat < 33.948 && s.lng < 131.1) || (s.lat < 33.75 && s.lng < 132.1)));
  return inKyushu && !keys.some((k) => FUKUOKA_SUBWAY.has(k) || JR_WEST.has(k)) && !SPECIAL.test(leg.train) ? 'jrkyushu' : null;
}

export const isExpressName = (train: string) => /\D\d+号/.test(train) && !NOT_EXPRESS.test(train);

function jrBase(total: number, local: number): number | null {
  const converted = Math.ceil(total - local + local * 1.1 - 1e-6);
  const real = Math.ceil(total - 1e-6);
  const key = `${converted},${real}`;
  if (local > 0.1) {
    const onlyLocal = total - local < 0.3;
    const fixed = onlyLocal ? JR_LOCAL_PAIR[key] ?? JR_LOCAL_ONE[converted] : JR_MIXED_PAIR[key];
    if (fixed) return fixed;
  }
  return band(JR_BASE, converted);
}

function jrExpress(leg: FareLeg, k: number): { yen: number | null; reservedOnly: boolean } {
  const [a, b] = [nameKey(leg.stops[0].name), nameKey(leg.stops[leg.stops.length - 1].name)];
  const both = (s: Set<string>) => s.has(a) && s.has(b);
  const reserved = EXPRESS_1030.some(both) ? 1030
    : both(HAKATA_NOGATA) || (k > 25 && EXPRESS_1130.some(both)) ? 1130
    : band(JR_EXPRESS, Math.ceil(k));
  if (reserved === null) return { yen: null, reservedOnly: false };
  const scenic = SCENIC.test(leg.train);
  return { yen: scenic ? reserved + SCENIC_ADD : reserved - FREE_SEAT_OFF, reservedOnly: scenic };
}

function jrKyushuParts(legs: FareLeg[]): MoveFarePart[] | null {
  const measured = legs.map(legKm);
  const total = measured.reduce((s, m) => s + m.total, 0);
  const local = measured.reduce((s, m) => s + m.local, 0);
  const stops = legs.flatMap((l) => l.stops.map((s) => nameKey(s.name)));
  const extra = stops.includes('宮崎空港') ? AIRPORT_LINE_ADD : 0;
  const base = range(spread(total).map((k) => jrBase(k, (local / total) * k)));
  if (!base) return null;
  const parts: MoveFarePart[] = [part('운임', 'jrkyushu', base, extra)];
  for (const [i, leg] of legs.entries()) {
    if (!isExpressName(leg.train)) continue;
    const got = spread(measured[i].total).map((k) => jrExpress(leg, k));
    const yen = range(got.map((g) => g.yen));
    if (!yen) return null;
    parts.push(part(got[0].reservedOnly ? '특급(지정석)' : '특급(자유석)', 'jrkyushu', yen));
  }
  return parts;
}

function part(label: string, source: MoveFarePart['source'], [yen, max, mid]: Range, add = 0): MoveFarePart {
  return { label, source, yen: yen + add, ...(max !== yen ? { max: max + add, mid: mid + add } : {}) };
}

function osakaParts(legs: FareLeg[]): MoveFarePart[] | null {
  const total = legs.reduce((s, l) => s + legKm(l).total, 0);
  const base = range(spread(total).map((k) => band(OSAKA_BASE, k)));
  return base && [part('지하철', 'osakametro', base)];
}

/* ---------- 전체 ---------- */

/** 이어 타는 같은 회사끼리 거리를 더해 셈하고, 하나라도 모르면 합계는 비운다 */
export function estimateJapanFare(legs: FareLeg[]): MoveFare {
  const parts: MoveFarePart[] = [];
  const unknown = new Set<string>();
  for (let i = 0; i < legs.length; ) {
    const company = companyOf(legs[i]);
    let j = i + 1;
    while (company && j < legs.length && companyOf(legs[j]) === company) j++;
    const run = legs.slice(i, j);
    const got = company === 'jrkyushu' ? jrKyushuParts(run) : company === 'osakametro' ? osakaParts(run) : null;
    if (got) parts.push(...got);
    else for (const l of run) unknown.add(l.highspeed ? '신칸센' : l.agency || '철도');
    i = j;
  }
  const fare: MoveFare = { currency: 'JPY' };
  if (parts.length) fare.parts = parts;
  if (unknown.size) fare.unknown = [...unknown];
  else if (parts.length) {
    fare.yen = parts.reduce((s, p) => s + p.yen, 0);
    const max = parts.reduce((s, p) => s + (p.max ?? p.yen), 0);
    if (max !== fare.yen) fare.max = max;
  }
  return fare;
}

/** 견줄 때 쓰는 값: 직접 적은 요금 → 가장 그럴듯한 셈 값. 모르면 null */
export function fareYen(fare?: MoveFare): number | null {
  if (!fare) return null;
  if (fare.manual !== undefined) return fare.manual;
  if (fare.yen === undefined) return null;
  return (fare.parts ?? []).reduce((s, p) => s + (p.mid ?? p.yen), 0) || fare.yen;
}

const won = (n: number) => n.toLocaleString('en-US');

/** 「예상 1,090~1,300엔」 · 「1,090엔(직접 적음)」 · 「요금 모름」 */
export function fareText(fare?: MoveFare): string {
  if (fare?.manual !== undefined) return `${won(fare.manual)}엔`;
  if (fare?.yen === undefined) return '요금 모름';
  return `예상 ${won(fare.yen)}${fare.max ? `~${won(fare.max)}` : ''}엔`;
}

/** 특급을 타지 않고 보통열차로만 갈 때의 요금. 특급이 없거나 셈하지 못했으면 null */
export function withoutExpress(fare?: MoveFare): MoveFare | null {
  const parts = fare?.parts?.filter((p) => !p.label.startsWith('특급'));
  if (fare?.yen === undefined || !parts?.length || parts.length === fare.parts!.length) return null;
  const yen = parts.reduce((s, p) => s + p.yen, 0);
  const max = parts.reduce((s, p) => s + (p.max ?? p.yen), 0);
  return { currency: 'JPY', parts, yen, ...(max !== yen ? { max } : {}) };
}

export const farePartText = (p: MoveFarePart) => `${p.label} ${won(p.yen)}${p.max ? `~${won(p.max)}` : ''}엔`;

/** 사용자가 눌러서 여는 Yahoo!乗換案内 주소(앱이 읽어 오지 않는다). localOnly면 신칸센 · 특급을 빼고 싼 순으로 */
export function yahooTransitUrl(legs: TransitRailLeg[], date?: string, localOnly = false): string | null {
  const first = legs[0];
  const last = legs[legs.length - 1];
  if (!first) return null;
  // 같은 이름의 다른 회사 역(なんば → 난카이)으로 새지 않게 오사카 메트로는 회사를 붙인다
  const name = (l: TransitRailLeg, s: string) => (/Osaka Metro/i.test(l.operator ?? '') && !/[(（]/.test(s) ? `${s}(大阪メトロ)` : s);
  const [hh, mm] = first.dep.split(':');
  const q = new URLSearchParams({
    from: name(first, first.fromLocal ?? first.fromName),
    to: name(last, last.toLocal ?? last.toName),
    ...(date ? { y: date.slice(0, 4), m: date.slice(5, 7), d: date.slice(8, 10) } : {}),
    hh, m1: mm[0], m2: mm[1],
    type: '1', ticket: 'normal', expkind: '1', ws: '3', s: localOnly ? '1' : '0',
  });
  if (!localOnly && legs.some((l) => l.highspeed)) q.set('shin', '1');
  if (!localOnly && legs.some((l) => l.highspeed || l.express)) q.set('ex', '1');
  return `https://transit.yahoo.co.jp/search/result?${q}`;
}

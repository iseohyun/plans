import type { PlanEntry, Stay } from '../types/plan';
import { addDays, todayStr } from '../types/plan';

/**
 * 영어 화면의 예시 플랜: 로그인하지 않은 사람(시험해 보는 사람)이 바로 둘러볼 수 있게 이 기기에 하나 만든다.
 * 공개된 장소만 쓰고 숙소와 행사는 지어낸 것임을 이름에 밝힌다. 날짜는 앞으로 다가오는 목요일부터 사흘.
 */
export const SAMPLE_ID = 'plan-sample-seoul';

export function sampleTrip(today = todayStr()) {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const d1 = addDays(today, 7 + ((4 - dow + 7) % 7));
  const [d2, d3] = [addDays(d1, 1), addDays(d1, 2)];
  const at = (gu: string, lat: number, lng: number) => ({ lat, lng, scope: 'domestic' as const, regionCode: '11', sigunguCode: gu });
  const [JONGNO, JUNG, YONGSAN, SEONGDONG, MAPO, YEONGDEUNGPO] = ['11010', '11020', '11030', '11040', '11140', '11190'];
  const walk = (min: number) => ({ min, by: 'Walk', mode: 'walk' as const });
  const metro = (min: number, by: string, stops: number) => ({ min, by, mode: 'bus' as const, stops });

  const entries: PlanEntry[] = [
    {
      id: 's1', date: d1, time: '10:00', end: '12:00', name: 'Gyeongbokgung Palace', place: 'Gyeongbokgung Palace', category: 'sightseeing', ...at(JONGNO, 37.579617, 126.977041),
      memo: 'Rent a hanbok nearby for the photos', details: { closedDays: 'Closed on Tuesdays (화요일)', summary: 'Main royal palace' },
      links: [{ url: 'https://royal.khs.go.kr/', label: 'Official site' }],
    },
    { id: 's2', date: d1, time: '12:30', end: '13:30', name: 'Insadong food alley', place: 'Insadong', category: 'meal', meal: 'lunch', ...at(JONGNO, 37.574017, 126.98499), move: walk(18), memo: 'Pick a place together when we get there' },
    { id: 's3', date: d1, time: '14:00', end: '15:30', name: 'Bukchon Hanok Village', place: 'Bukchon', category: 'sightseeing', ...at(JONGNO, 37.582604, 126.983998), move: walk(17), memo: 'People live here, so keep your voice down' },
    {
      id: 's4', date: d1, time: '18:00', end: '20:00', name: 'N Seoul Tower at sunset', place: 'Namsan', category: 'sightseeing', ...at(YONGSAN, 37.551169, 126.988227), move: metro(45, 'Subway Line 3 → cable car', 4),
      alternatives: [
        { id: 's4b', name: 'National Museum of Korea', place: 'Ichon', memo: 'Good choice if it rains', details: { summary: 'Indoors, rain plan' }, ...at(YONGSAN, 37.523852, 126.980474) },
        { id: 's4c', name: 'Dongdaemun Design Plaza', place: 'DDP', memo: 'Open late, night lights', details: { summary: 'Night view' }, ...at(JUNG, 37.566503, 127.009071) },
      ],
    },
    { id: 's5', date: d2, time: '10:30', end: '12:00', name: 'Changdeokgung Palace', place: 'Changdeokgung', category: 'sightseeing', ...at(JONGNO, 37.579389, 126.991048), memo: 'The Secret Garden needs a separate ticket', details: { closedDays: 'Closed on Mondays (월요일)' } },
    { id: 's6', date: d2, time: '12:30', end: '13:30', name: 'Gwangjang Market', place: 'Gwangjang Market', category: 'meal', meal: 'lunch', ...at(JONGNO, 37.570107, 126.999572), move: walk(22), memo: 'Street food, bring some cash' },
    { id: 's7', date: d2, time: '15:00', end: '17:00', name: 'Seoul Forest', place: 'Seoul Forest', category: 'activity', ...at(SEONGDONG, 37.544388, 127.037442), move: metro(35, 'Subway Line 2 → Suin-Bundang Line', 8) },
    {
      id: 's8', date: d2, time: '19:30', end: '21:00', name: 'Riverside concert (sample event)', place: 'Yeouido Hangang Park', category: 'activity', ...at(YEONGDEUNGPO, 37.528475, 126.932793), move: metro(50, 'Subway Suin-Bundang Line → Line 5', 14),
      memo: 'A made-up event that shows how Plan check works',
      details: { check: { event: true, entryBy: '20:00', firstCome: true, entryNote: 'Come early for a good spot', notices: [{ text: 'Example notice: the riverside road closes at 18:00' }] } },
    },
    { id: 's9', date: d3, time: '11:00', end: '13:00', name: 'Hongdae shopping street', place: 'Hongdae', category: 'activity', ...at(MAPO, 37.556264, 126.923772) },
    { id: 's10', date: d3, time: '15:00', end: '16:30', name: 'Myeongdong', place: 'Myeongdong', category: 'activity', ...at(JUNG, 37.563576, 126.985022), move: metro(30, 'Subway Line 2 → Line 4', 6), memo: 'Last-minute gifts' },
  ];
  const stays: Stay[] = [{ id: 'st1', name: 'My guesthouse (sample)', address: 'Jongno-gu, Seoul', lat: 37.5716, lng: 126.9918, checkIn: d1, checkInFrom: '21:00', checkOut: d3, visits: [{ date: d1, time: '21:00' }, { date: d2 }], checkOutBy: '10:30', memo: 'A made-up place to stay' }];
  return { id: SAMPLE_ID, title: 'Sample: 3 days in Seoul', entries, stays, basics: { text: 'Public transit, 2 adults, relaxed pace' } };
}

import { isJapanRegion } from '../constants/regions';
import type { Plan } from '../types/plan';
import type { StoredDocRow } from './byosStorage';
import { DEFAULT_GUIDES, isDefaultGuide, type Guide } from './guides';

/**
 * 「AI에게 건네기」: 밖의 AI가 가이드와 플랜 파일을 바로 찾게 하는 짧은 글(시험: scripts/handoff-test.mjs).
 * 주소만 적는다. 플랜 내용 · 예약번호 · 계정은 넣지 않고, Drive 파일의 공유 권한도 바꾸지 않는다.
 */

const SITE = 'https://plans.iseohyun.com';
const driveUrl = (fileId: string) => `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;

export interface Handoff {
  text: string;
  /** drive: 링크를 넣음 · pending: 링크는 넣었으나 아직 올리지 못한 변경이 있음 · none: Drive에 파일이 없음 */
  file: 'drive' | 'pending' | 'none';
}

export function buildHandoff(plan: Pick<Plan, 'id' | 'title' | 'entries'>, row: Pick<StoredDocRow, 'remoteFileId' | 'dirty'> | null, mine: Guide[], lang: 'ko' | 'en'): Handoff {
  const ko = lang === 'ko';
  const japan = plan.entries.some((e) => isJapanRegion(e.regionCode) || e.country === '일본');
  const domestic = plan.entries.some((e) => e.scope === 'domestic');
  // 아직 장소가 없는 플랜은 어디인지 모르므로 둘 다 알려 준다
  const wanted = DEFAULT_GUIDES.filter((g) => g.id === 'common' || (g.id === 'japan' ? japan || !domestic : domestic || !japan));
  const guides = [
    ...wanted.map((g) => {
      const file = mine.find((m) => m.id === g.id)?.file;
      return `- ${g.title}: ${file ? driveUrl(file.id) : `${SITE}/guides/${g.id}.md`}`;
    }),
    ...mine.filter((m) => !isDefaultGuide(m.id) && m.file).map((m) => `- ${m.title}: ${driveUrl(m.file!.id)}`),
  ];
  const name = `${plan.id}.plan.json`;
  const fileId = row?.remoteFileId;
  const lines = ko
    ? [
        `여행 플랜 「${plan.title}」을(를) 함께 고쳐 주세요.`,
        '',
        '1. 먼저 읽을 입력 가이드',
        ...guides,
        '',
        '2. 고칠 플랜 파일(SH BYOS JSON)',
        ...(fileId
          ? [`- ${driveUrl(fileId)}`, `- 내 Google Drive의 iseohyun-data/plans/${name}`, '- 비공개 파일입니다. Google Drive에 연결할 수 없으면 공유 설정을 바꾸지 말고, 파일을 달라고 말해 주세요.']
          : ['- 아직 Google Drive에 없습니다. .plan.json 파일을 달라고 말해 주세요.']),
      ]
    : [
        `Please help me edit my travel plan "${plan.title}".`,
        '',
        '1. Read these input guides first (in Korean)',
        ...guides,
        '',
        '2. The plan file to edit (SH BYOS JSON)',
        ...(fileId
          ? [`- ${driveUrl(fileId)}`, `- In my Google Drive: iseohyun-data/plans/${name}`, '- The file is private. If you cannot connect to Google Drive, do not change its sharing; ask me for the file instead.']
          : ['- It is not in Google Drive yet. Ask me for the .plan.json file.']),
      ];
  return { text: lines.join('\n'), file: !fileId ? 'none' : row?.dirty ? 'pending' : 'drive' };
}

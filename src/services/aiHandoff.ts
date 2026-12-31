import { isJapanRegion } from '../constants/regions';
import { SITE } from '../constants/site';
import type { Plan } from '../types/plan';
import type { StoredDocRow } from './byosStorage';
import { DEFAULT_GUIDES, isDefaultGuide, type Guide } from './guides';

/**
 * 「AI에게 건네기」: 밖의 AI가 가이드와 플랜 파일을 바로 찾게 하는 짧은 글(시험: scripts/handoff-test.mjs).
 * 주소만 적는다. 플랜 내용 · 예약번호 · 계정은 넣지 않고, Drive 파일의 공유 권한도 바꾸지 않는다.
 */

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
  const survey = `${SITE}/#plan/${encodeURIComponent(plan.id)}/survey`;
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
        '',
        '3. 진행 차례',
        '- 개론: 날짜 · 지역 · 인원 · 이동 방법 · 꼭 갈 곳 가운데 파일에 없는 것만 한 번에 물어봐 주세요.',
        `- 취향: data.basics의 survey(나)와 companions(일행)를 읽습니다. survey가 비어 있으면 이 주소로 문진표를 채워 달라고 하고 기다려 주세요: ${survey}`,
        '- 작성: 뼈대를 먼저 보여 주고, 내가 좋다고 하면 파일에 저장합니다. 있던 내용을 지우거나 바꾸기 전에는 물어봐 주세요.',
        '- 마무리: 가이드의 「일정 검증」대로 확인하고, 찾지 못한 값은 비워 둔 채 남은 일을 알려 주세요.',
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
        '',
        '3. How to proceed',
        '- Basics: ask me once, only for what the file lacks among dates, area, people, how we travel and must-see places.',
        `- Preferences: read survey (me) and companions (others) in data.basics. If survey is empty, ask me to fill it in here and wait: ${survey}`,
        '- Draft: show me an outline first and save it to the file once I agree. Ask before removing or changing what is already there.',
        '- Finish: check it as the guide says (일정 검증), leave what you could not find empty, and tell me what is left.',
      ];
  return { text: lines.join('\n'), file: !fileId ? 'none' : row?.dirty ? 'pending' : 'drive' };
}

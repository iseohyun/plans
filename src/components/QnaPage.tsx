import { useMemo, useState } from 'react';
import page from './Page.module.css';
import styles from './QnaPage.module.css';

interface QnaEntry {
  id: string;
  q: string;
  a: string[];
}

const ITEMS: QnaEntry[] = [
  {
    id: 'data-storage',
    q: '데이터는 어디에 저장이 되나요?',
    a: [
      '일정과 위치, 숙박 등의 데이터는 이 기기의 브라우저 저장소(IndexedDB)와 사용자가 직접 연결한 개인 클라우드(Google Drive · Microsoft OneDrive 등 BYOS 저장소)에만 저장되며, 서비스 운영 서버에는 저장되지 않습니다.',
      '서비스 관리자(운영자)는 사용자의 데이터를 알 수 없고, 애초에 데이터를 소지한 적이 없으므로 삭제되거나 분실된 데이터를 복구해 드릴 수 없습니다.',
      '저장된 파일의 복구나 계정 문제로 도움을 받으시려면 이용 중인 클라우드 제공자(Google 또는 Microsoft 팀)에 직접 문의해 주세요.',
    ],
  },
  {
    id: 'privacy',
    q: '내 일정과 위치 정보는 다른 사람에게 보이나요?',
    a: [
      '아니요. 일정과 위치, 숙박 정보는 본인의 기기와 연결된 개인 클라우드 저장소에만 보관되며 다른 사람은 읽을 수 없습니다.',
      '직접 기간 제한 공유 링크를 만든 경우에만 선택한 날짜와 항목의 사본이 링크 수신자에게 읽기 전용으로 공개됩니다(영수증 사진·PIN·예약자 메일은 제외).',
    ],
  },
  {
    id: 'offline-map',
    q: '비행기나 통신이 약한 곳에서도 지도를 볼 수 있나요?',
    a: [
      '행정구역 지도(경계 · 큰길)는 기기 캐시(geo-v1)에 저장되므로 통신이 없어도 볼 수 있습니다. 전체 설정의 「지도 미리 받기」를 켜거나 플랜 화면 상단 설정의 「지도 받기(오프라인)」로 미리 받아 두세요.',
      '거리 지도(OpenStreetMap 타일)는 대량 사전 다운로드를 지원하지 않으므로 오프라인 환경에서는 행정구역 보기를 권장합니다.',
    ],
  },
  {
    id: 'map-lock',
    q: '모바일에서 지도가 움직이지 않고 화면만 스크롤됩니다.',
    a: [
      '모바일(600px 이하)에서는 본문 스크롤을 방해하지 않기 위해 지도가 기본 잠금 상태로 시작합니다.',
      '지도 오른쪽 위 리모컨의 자물쇠 아이콘을 누르거나, 지도를 옆으로 밀었을 때 하단에 뜨는 「켜기」 버튼을 누르면 이동·확대가 풀립니다. 두 손가락 핀치 줌은 자동으로 잠금이 해제됩니다.',
    ],
  },
  {
    id: 'split-schedule',
    q: '동행자와 일정이 잠시 나뉠 때는 어떻게 입력하나요?',
    a: [
      '일정 이름에 「[일정 분리]」가 포함된 항목을 넣으면 그 다음 일정부터 편집 상자에서 왼쪽(L) · 오른쪽(R) 갈래를 지정할 수 있습니다.',
      '다시 만나는 일정 이름에 「[일정 합체]」를 넣으면 두 갈래가 하나로 합쳐집니다.',
    ],
  },
  {
    id: 'rail-side',
    q: '사이드바(레일)를 왼쪽으로 옮길 수 있나요?',
    a: [
      '네. 전체 설정 › 기본세팅 › 「레일 위치」에서 왼쪽 또는 오른쪽을 고를 수 있습니다. Plans 계열 기본값은 오른쪽이지만 사용자 설정이 항상 우선합니다.',
    ],
  },
  {
    id: 'saved-geo',
    q: '저장한 지도 자료 용량을 확인하거나 나라별로 지울 수 있나요?',
    a: [
      '전체 설정 › 지도세팅 › 「저장한 지도 자료」 표에서 나라별 행정지도 · 도로정보 용량과 버전을 확인하고, 칸마다 새로고침 또는 삭제 아이콘으로 개별 관리할 수 있습니다.',
    ],
  },
  {
    id: 'actual-track',
    q: '계획과 실제 이동 동선을 비교하려면 어떻게 하나요?',
    a: [
      '플랜 화면 헤더 「…」의 「플랜 관리」에서 「+ 실제 동선」으로 위치 기록 JSON 파일을 넣으면 레일의 발자국(실제 보기) 버튼이 활성화됩니다.',
      '계획과 다른 항목에는 「!」 버튼이 나타나며, 계획 원본을 훼손하지 않고 실제 기록 메모만 반영할 수 있습니다.',
    ],
  },
];

/**
 * QnA 페이지 (WebApp Common GUI qna-page 표준: Q/A 배지 · 접기/펼치기 · 페이지 내 실시간 검색).
 * 보조 페이지 제목은 헤더에 표시되므로 본문 상단에 중복 h2를 두지 않는다.
 */
export function QnaPage() {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ITEMS;
    return ITEMS.filter((item) => item.q.toLowerCase().includes(q) || item.a.some((p) => p.toLowerCase().includes(q)));
  }, [query]);

  return (
    <div className={page.page}>
      <div className={styles.searchWrap}>
        <input
          type="search"
          className={styles.searchInput}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="질문이나 답변 검색..."
          aria-label="QnA 검색"
        />
      </div>

      {filtered.length === 0 ? (
        <p className={styles.empty}>일치하는 질문이 없습니다.</p>
      ) : (
        <div className={styles.list}>
          {filtered.map((item) => (
            <details key={item.id} className={styles.item} open>
              <summary className={styles.q}>
                <span className={`${styles.badge} ${styles.isQ}`} aria-hidden="true">Q</span>
                <span className={styles.qText}>{item.q}</span>
              </summary>
              <div className={styles.a}>
                <span className={`${styles.badge} ${styles.isA}`} aria-hidden="true">A</span>
                <div className={styles.aBody}>
                  {item.a.map((text, idx) => (
                    <p key={idx}>{text}</p>
                  ))}
                </div>
              </div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

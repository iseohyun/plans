import { useEffect, useRef, useState } from 'react';
import styles from './PrismText.module.css';

/** 한 면의 높이(px). CSS의 --prism-h와 같게 */
const FACE_H = 34;
/** 세모 기둥의 중심에서 면까지 거리: 높이 h인 정삼각형 기둥 → h / (2·tan 60°) */
const DEPTH = FACE_H / (2 * Math.tan(Math.PI / 3));

/**
 * 세모 기둥 글: 세 면에 글을 적어 두고, 글이 바뀌면 기둥을 위로 120°씩 굴려 다음 면이 아래에서 올라오게 한다.
 * 새 글은 지금 면의 바로 아래 면(다음에 앞으로 올 면)에 적고 나서 돌린다.
 */
export function PrismText({ text, label, stepMs }: { text: string; label?: string; stepMs?: number }) {
  // 빨리 넘길 때는 다음 글이 오기 전에 다 돌도록 굴리는 시간을 줄인다(한 칸 시간의 60%, 최대 0.65초).
  const turnMs = Math.min(650, (stepMs ?? Infinity) * 0.6);
  const [state, setState] = useState({ turn: 0, faces: [text, '', ''] });
  const shown = useRef(text);

  useEffect(() => {
    if (text === shown.current) return;
    shown.current = text;
    setState(({ turn, faces }) => {
      const next = turn + 1;
      const f = [...faces];
      f[next % 3] = text;
      return { turn: next, faces: f };
    });
  }, [text]);

  return (
    <div className={styles.prism} style={{ height: FACE_H }} aria-live="polite" aria-label={label}>
      <div className={styles.rot} style={{ transform: `translateZ(${-DEPTH}px) rotateX(${state.turn * 120}deg)`, transitionDuration: `${turnMs}ms` }}>
        {state.faces.map((t, k) => (
          <div
            key={k}
            className={styles.face}
            style={{ transform: `rotateX(${-k * 120}deg) translateZ(${DEPTH}px)` }}
            aria-hidden={k !== state.turn % 3}
          >
            <span className={styles.faceText} title={t}>{t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

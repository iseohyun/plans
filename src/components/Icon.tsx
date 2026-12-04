/** Common GUI 공통 아이콘(public/icons.svg)의 그림 하나. */
export function Icon({ name, size }: { name: string; size?: 14 | 20 | 24 }) {
  const cls = size === 24 ? 'ico ico-24' : size === 14 ? 'ico ico-14' : 'ico';
  return (
    <svg className={cls} aria-hidden="true">
      <use href={`/icons.svg#i-${name}`} />
    </svg>
  );
}

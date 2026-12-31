/** 일정 제목: 앞의 끼니(점심: …)만 화면 언어를 따르고, 사람이 적은 이름은 그대로 둔다 */
export function TitleText({ text }: { text: string }) {
  const m = text.match(/^(아침|점심|저녁|간식):([\s\S]*)$/);
  if (!m) return <span translate="no">{text}</span>;
  return <><span>{m[1]}</span>:<span translate="no">{m[2]}</span></>;
}

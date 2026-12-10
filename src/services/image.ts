/**
 * 영수증 사진 줄이기. Firebase Storage를 쓰지 않고 플랜 문서 안에 넣으므로(문서 하나 1MB까지) 작게 만든다:
 * 긴 변 1280px부터, 글자가 읽히는 범위에서 화질 · 크기를 낮춰 MAX_BYTES 아래로.
 */
const MAX_BYTES = 220_000;

export async function shrinkImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('사진 파일만 넣을 수 있습니다.');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('사진을 읽지 못했습니다. JPG · PNG로 다시 넣어 주세요.');
  });
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('이 브라우저에서는 사진을 줄이지 못합니다.');
  try {
    for (const side of [1280, 1024, 800]) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      ctx.fillStyle = '#fff'; // 투명 PNG도 흰 바탕으로
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const q of [0.72, 0.6, 0.5]) {
        const url = canvas.toDataURL('image/jpeg', q);
        if (url.length <= MAX_BYTES) return url;
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error('사진이 너무 커서 줄이지 못했습니다. 영수증 부분만 잘라서 넣어 주세요.');
}

import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { resolveAssetUrl } from '../services/byosStorage';

/**
 * BYOS 자산 경로(plans/assets/...) 또는 기존 data: URL 이미지를 투명하게 해석해 그린다.
 */
export function AssetImg({ src, ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  const [resolved, setResolved] = useState<string | null>(() =>
    src && (src.startsWith('data:') || src.startsWith('blob:') || /^https?:\/\//i.test(src)) ? src : null,
  );

  useEffect(() => {
    let alive = true;
    if (!src) {
      setResolved(null);
      return;
    }
    if (src.startsWith('data:') || src.startsWith('blob:') || /^https?:\/\//i.test(src)) {
      setResolved(src);
      return;
    }
    void resolveAssetUrl(src).then((u) => {
      if (alive) setResolved(u);
    });
    return () => {
      alive = false;
    };
  }, [src]);

  if (!resolved) return null;
  return <img src={resolved} {...rest} />;
}

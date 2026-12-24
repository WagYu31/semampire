import { useState } from 'react';
import { siteConfig } from '../data/site';

export function ProductThumb({
  src,
  alt = '',
  label = '',
  className = '',
  fallbackClassName = '',
  eager = false,
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <span className={`cw-img-fallback ${fallbackClassName}`.trim()} aria-hidden="true">
        <img src={siteConfig.logo} alt="" className="cw-img-fallback__logo" />
        {label && <span className="cw-img-fallback__label">{label}</span>}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : undefined}
      decoding="async"
      className={className}
      onError={() => setFailed(true)}
    />
  );
}

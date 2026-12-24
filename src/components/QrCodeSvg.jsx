import { useMemo } from 'react';
import { encodeQrMatrix } from '../utils/qr';

export function QrCodeSvg({
  value,
  size = 188,
  quietZone = 3,
  darkColor = '#0a225e',
  lightColor = '#ffffff',
  label,
}) {
  const matrix = useMemo(() => {
    if (!value) return [];
    try {
      return encodeQrMatrix(value);
    } catch {
      return [];
    }
  }, [value]);

  if (matrix.length === 0) return null;

  const n = matrix.length;
  const total = n + quietZone * 2;

  return (
    <svg
      viewBox={`0 0 ${total} ${total}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label || `QR Code`}
      style={{ display: 'block', maxWidth: '100%', height: 'auto' }}
    >
      <rect width={total} height={total} fill={lightColor} />
      <g fill={darkColor}>
        {matrix.map((row, r) =>
          row.map((dark, c) =>
            dark ? (
              <rect key={`${r}-${c}`} x={c + quietZone} y={r + quietZone} width="1" height="1" />
            ) : null
          )
        )}
      </g>
    </svg>
  );
}

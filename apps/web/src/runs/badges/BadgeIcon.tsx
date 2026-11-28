import { useState } from 'react';

import type { BadgeColors } from '@runvista/pokemon/badges';

interface BadgeIconProps {
  colors: BadgeColors;
  obtained: boolean;
  /** Imagen real de la medalla. Si falta o no carga, se dibuja un escudo con los colores. */
  imageUrl?: string;
  className?: string;
}

const OUTLINE = '#1b1b1b';

// Las pendientes se ven apagadas; las obtenidas, con todo su color.
const PENDING_FILTER = 'grayscale(1) opacity(0.35)';

/**
 * Icono de una medalla. Usa la imagen real y, si no está disponible, un escudo
 * vectorial propio con los colores del gimnasio. La interfaz muestra solo el icono:
 * el nombre va en el `aria-label` del control que lo contiene.
 */
export function BadgeIcon({ colors, obtained, imageUrl, className }: BadgeIconProps) {
  // Si la imagen falla, recordamos cuál para no reintentarla en cada render.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const filter = obtained ? undefined : PENDING_FILTER;

  if (imageUrl && failedUrl !== imageUrl) {
    return (
      <img
        src={imageUrl}
        alt=""
        draggable={false}
        decoding="async"
        data-badge-obtained={obtained}
        className={`${className ?? ''} object-contain`}
        style={{ filter }}
        onError={() => setFailedUrl(imageUrl)}
      />
    );
  }

  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
      data-badge-obtained={obtained}
      data-badge-fallback="true"
      className={className}
      style={{ filter }}
    >
      <path
        d="M50 6 L88 18 L88 52 C88 74 72 88 50 96 C28 88 12 74 12 52 L12 18 Z"
        fill={colors.primary}
        stroke={OUTLINE}
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path
        d="M50 22 L74 30 L74 52 C74 66 64 75 50 81 C36 75 26 66 26 52 L26 30 Z"
        fill={colors.secondary}
      />
      <circle cx="50" cy="50" r="7" fill="#f5f5f5" stroke={OUTLINE} strokeWidth="2.5" />
    </svg>
  );
}

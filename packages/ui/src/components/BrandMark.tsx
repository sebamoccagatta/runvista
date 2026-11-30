import type { ComponentPropsWithoutRef } from 'react';

export function BrandMark({ className = '', ...props }: ComponentPropsWithoutRef<'svg'>) {
  return (
    <svg
      {...props}
      viewBox="0 0 32 32"
      width="32"
      height="32"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M3 7h12a10 10 0 0 1 0 20H3V7Z" fill="currentColor" />
      <path d="M11 13h5a4 4 0 0 1 0 8h-5v-8Z" fill="var(--brand-mark-cutout, #14151c)" />
      <path d="m21 3 8 6-8 6V3Z" fill="currentColor" />
    </svg>
  );
}

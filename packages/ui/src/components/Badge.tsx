import type { ComponentPropsWithRef } from 'react';

type BadgeTone = 'neutral' | 'brand' | 'accent' | 'success' | 'danger';

export type BadgeProps = ComponentPropsWithRef<'span'> & {
  tone?: BadgeTone;
};

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-subtle/60 text-text-secondary',
  brand: 'bg-brand/15 text-brand',
  accent: 'bg-accent/15 text-accent',
  success: 'bg-success/15 text-success',
  danger: 'bg-danger/15 text-danger',
};

export function Badge({ tone = 'neutral', className = '', children, ...props }: BadgeProps) {
  return (
    <span
      {...props}
      className={[
        'inline-flex items-center rounded-md px-2.5 py-1',
        'text-xs font-semibold',
        tones[tone],
        className,
      ].join(' ')}
    >
      {children}
    </span>
  );
}

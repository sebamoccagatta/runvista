import type { ComponentPropsWithRef } from 'react';

export type CardProps = ComponentPropsWithRef<'div'> & {
  elevated?: boolean;
};

export function Card({ elevated = false, className = '', children, ...props }: CardProps) {
  return (
    <div
      {...props}
      className={[
        'rounded-card border border-border/60 p-6',
        elevated ? 'bg-surface-raised' : 'bg-surface',
        className,
      ].join(' ')}
    >
      {children}
    </div>
  );
}

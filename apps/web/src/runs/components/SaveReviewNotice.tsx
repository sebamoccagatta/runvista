import type { ReactNode } from 'react';

import { secondaryButton } from '../types';
import type { SaveReview } from './use-save-review';

interface SaveReviewNoticeProps {
  review: SaveReview | null;
  onCheck: () => void;
  /** Qué mirar ahora que los datos están actualizados. */
  children: ReactNode;
}

/** Aviso de un guardado con resultado desconocido, junto a la operación que lo produjo. */
export function SaveReviewNotice({ review, onCheck, children }: SaveReviewNoticeProps) {
  if (!review) {
    return null;
  }

  return (
    <div role="alert" className="rounded-xl border border-brand/40 bg-surface-raised p-4 text-sm">
      <p className="font-semibold text-text-primary">
        {review === 'saving'
          ? 'El último cambio todavía se está guardando.'
          : 'No pudimos confirmar si el último cambio se guardó.'}
      </p>

      <div className="mt-1 leading-6 text-text-secondary">
        {review === 'saving' && 'Cuando termine, volvemos a consultar los datos.'}
        {review === 'checking' && 'Estamos consultando los datos actuales…'}
        {review === 'failed' &&
          'Tampoco pudimos consultar los datos actuales. Hay que revisarlos antes de repetirlo.'}
        {review === 'checked' && children}
      </div>

      {review === 'failed' && (
        <button type="button" className={`${secondaryButton} mt-3`} onClick={onCheck}>
          Volver a consultar
        </button>
      )}
    </div>
  );
}

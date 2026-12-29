import type { ReactNode } from 'react';

import { DiscardPendingCreate } from '../recovery/DiscardPendingCreate';
import { primaryButton, secondaryButton } from '../types';

const noticeStyles = 'rounded-xl border border-brand/40 bg-surface-raised p-4 text-sm';

interface PendingRegistrationNoticeProps {
  detail: string;
  onCheck: () => void;
  onDiscard: () => void;
  children?: ReactNode;
}

/** Un alta enviada que no está en la lista que se acaba de consultar. */
export function PendingRegistrationNotice({
  detail,
  onCheck,
  onDiscard,
  children,
}: PendingRegistrationNoticeProps) {
  return (
    <div role="alert" className={noticeStyles}>
      <p className="font-semibold text-text-primary">
        El último Pokémon que registraste todavía no figura.
      </p>
      <p className="mt-1 leading-6 text-text-secondary">{detail}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        {children}
        <button type="button" className={secondaryButton} onClick={onCheck}>
          Volver a consultar
        </button>
        <DiscardPendingCreate onDiscard={onDiscard} />
      </div>
    </div>
  );
}

interface ExistingPokemonNoticeProps {
  /** Cómo está ahora, que puede no ser como se lo registró. */
  summary: string;
  /** Lo escrito no coincide: hay que decidir qué hacer con eso. */
  differs: boolean;
  onEdit: () => void;
  onRegisterAnother: () => void;
  onAcknowledge: () => void;
}

/** El alta ya existía. Encontrarla prueba que existe, no que conserve los datos originales. */
export function ExistingPokemonNotice({
  summary,
  differs,
  onEdit,
  onRegisterAnother,
  onAcknowledge,
}: ExistingPokemonNoticeProps) {
  return (
    <div role="alert" className={noticeStyles}>
      <p className="font-semibold text-text-primary">Ese Pokémon ya estaba registrado.</p>
      <p className="mt-1 leading-6 text-text-secondary">
        Así está ahora: {summary}.
        {differs && ' No coincide con lo que escribiste, que sigue en el formulario.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        {differs ? (
          <>
            <button type="button" className={primaryButton} onClick={onEdit}>
              Editar el existente
            </button>
            <button type="button" className={secondaryButton} onClick={onRegisterAnother}>
              Registrar otro
            </button>
          </>
        ) : (
          <button type="button" className={secondaryButton} onClick={onAcknowledge}>
            Entendido
          </button>
        )}
      </div>
    </div>
  );
}

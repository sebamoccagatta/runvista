import { useState } from 'react';

import { secondaryButton } from '../types';

/** Descartar no cancela lo enviado: se avisa antes de olvidar el id con el que se reconoce. */
export function DiscardPendingCreate({ onDiscard }: { onDiscard: () => void }) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button type="button" className={secondaryButton} onClick={() => setConfirming(true)}>
        Descartar
      </button>
    );
  }

  return (
    <div role="group" aria-label="Descartar el alta" className="w-full space-y-3">
      <p className="text-sm leading-6 text-text-primary">
        Descartarla no la cancela: todavía podría aparecer. Si después la cargás de nuevo, puede
        quedar duplicada.
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={secondaryButton} onClick={onDiscard}>
          Descartar igual
        </button>
        <button type="button" className={secondaryButton} onClick={() => setConfirming(false)}>
          Conservarla
        </button>
      </div>
    </div>
  );
}

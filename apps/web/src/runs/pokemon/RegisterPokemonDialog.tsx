import { Icon } from '@runvista/ui';
import { useEffect, useRef, type ReactNode } from 'react';

interface RegisterPokemonDialogProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Diálogo de registro. El contenido sigue montado al cerrarlo, así que lo escrito se conserva en
 * memoria mientras la sección esté abierta.
 */
export function RegisterPokemonDialog({ open, onClose, children }: RegisterPokemonDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;

    if (!dialog || dialog.open === open) {
      return;
    }

    if (typeof dialog.showModal !== 'function') {
      // jsdom no implementa los diálogos modales.
      dialog.open = open;
    } else if (open) {
      dialog.showModal();
    } else {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="register-pokemon-heading"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-card border border-border bg-surface p-0 text-text-primary backdrop:bg-canvas/80"
    >
      <div className="p-5 sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 id="register-pokemon-heading" className="font-display text-xl font-semibold">
              Registrar Pokémon
            </h2>
            <p className="mt-1 text-sm text-text-secondary">Agregá un Pokémon a esta partida.</p>
          </div>
          <button
            type="button"
            aria-label="Cerrar registro"
            onClick={onClose}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-raised hover:text-text-primary"
          >
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

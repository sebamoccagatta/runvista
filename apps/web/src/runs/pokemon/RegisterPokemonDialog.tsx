import { ModalDialog, ModalHeader } from '@runvista/ui';
import type { ReactNode } from 'react';

interface RegisterPokemonDialogProps {
  open: boolean;
  /** Hay un alta en curso. */
  locked: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Diálogo de registro. El contenido sigue montado al cerrarlo, así que lo escrito se conserva en
 * memoria mientras la sección esté abierta.
 */
export function RegisterPokemonDialog({
  open,
  locked,
  onClose,
  children,
}: RegisterPokemonDialogProps) {
  return (
    <ModalDialog
      titleId="register-pokemon-heading"
      size="xl"
      open={open}
      locked={locked}
      onClose={onClose}
    >
      <ModalHeader divided onClose={onClose} closeLabel="Cerrar registro" closeDisabled={locked}>
        <h2 id="register-pokemon-heading" className="font-display text-xl font-semibold">
          Registrar Pokémon
        </h2>
        <p className="mt-1 text-sm text-text-secondary">Agregá un Pokémon a esta partida.</p>
      </ModalHeader>
      {children}
    </ModalDialog>
  );
}

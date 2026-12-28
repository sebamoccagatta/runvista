import { ModalBody, ModalDialog, ModalFooter, ModalHeader } from '@runvista/ui';
import type { ReactNode } from 'react';

import { primaryButton, secondaryButton } from '../types';

interface LeaveRunDialogProps {
  runTitle: string;
  leaving: boolean;
  /** Queda una salida sin confirmar que todavía no se pudo comprobar. */
  blocked: boolean;
  error: string | null;
  notice: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}

export function LeaveRunDialog({
  runTitle,
  leaving,
  blocked,
  error,
  notice,
  onCancel,
  onConfirm,
}: LeaveRunDialogProps) {
  return (
    <ModalDialog
      titleId="leave-run-title"
      descriptionId="leave-run-description"
      role="alertdialog"
      size="md"
      locked={leaving}
      onClose={onCancel}
    >
      <ModalHeader>
        <h2 id="leave-run-title" className="font-display text-2xl font-semibold">
          ¿Salir de esta partida?
        </h2>
      </ModalHeader>

      <ModalBody className="space-y-4 py-1">
        <p id="leave-run-description" className="text-sm leading-6 break-words text-text-secondary">
          Vas a perder el acceso a <strong className="text-text-primary">{runTitle}</strong>: no vas
          a poder ver ni editar su equipo y sus medallas. Para volver, necesitás una invitación
          nueva.
        </p>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
          >
            {error}
          </p>
        )}

        {notice}
      </ModalBody>

      <ModalFooter>
        <button type="button" disabled={leaving} onClick={onCancel} className={secondaryButton}>
          Cancelar
        </button>

        <button
          type="button"
          disabled={leaving || blocked}
          onClick={onConfirm}
          className={primaryButton}
        >
          {leaving ? 'Saliendo...' : 'Salir de la partida'}
        </button>
      </ModalFooter>
    </ModalDialog>
  );
}

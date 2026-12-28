import { useEffect, useRef, type ReactNode } from 'react';

export interface ModalDialogProps {
  /** Id del título visible, para `aria-labelledby`. */
  titleId: string;
  /** Mientras haya una operación en curso, Escape y el fondo no cierran el diálogo. */
  locked?: boolean;
  onClose: () => void;
  children: ReactNode;
}

const FOCUSABLE =
  'input:not(:disabled), textarea:not(:disabled), select:not(:disabled), button:not(:disabled)';

/**
 * Diálogo modal sin dependencias: mueve el foco dentro, lo mantiene con Tab y lo devuelve al
 * elemento que lo abrió cuando se cierra. Solo presenta; quien lo usa decide qué hacer al cerrar.
 */
export function ModalDialog({ titleId, locked = false, onClose, children }: ModalDialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    const firstControl = panel?.querySelector<HTMLElement>(FOCUSABLE);

    (firstControl ?? panel)?.focus();

    return () => {
      if (previous?.isConnected) {
        previous.focus();
      }
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (!locked) {
          event.preventDefault();
          onClose();
        }

        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const panel = panelRef.current;
      const controls = Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
      const active = document.activeElement;

      if (controls.length === 0) {
        event.preventDefault();
        panel?.focus();
        return;
      }

      const first = controls[0]!;
      const last = controls[controls.length - 1]!;

      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [locked, onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 px-5 py-8 backdrop-blur-[2px]">
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-full w-full max-w-lg overflow-y-auto rounded-card border border-border bg-surface p-6 outline-none sm:p-8"
      >
        {children}
      </div>
    </div>
  );
}

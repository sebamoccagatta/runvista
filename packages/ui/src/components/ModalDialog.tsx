import { useEffect, useRef, type ReactNode } from 'react';

import { Icon } from './Icon';

export interface ModalDialogProps {
  /** Id del título visible, para `aria-labelledby`. */
  titleId: string;
  descriptionId?: string;
  /** Cerrado, el contenido sigue montado: conserva lo escrito sin mostrarlo. */
  open?: boolean;
  /** Mientras haya una operación en curso, ni Escape ni el navegador cierran el diálogo. */
  locked?: boolean;
  role?: 'dialog' | 'alertdialog';
  size?: 'md' | 'lg' | 'xl';
  onClose: () => void;
  /** `ModalHeader`, `ModalBody` y `ModalFooter`. Un `<form>` que los agrupe usa `contents`. */
  children: ReactNode;
}

const FOCUSABLE =
  'input:not(:disabled), textarea:not(:disabled), select:not(:disabled), button:not(:disabled), ' +
  'a[href], summary';

const SIZES = { md: 'max-w-md', lg: 'max-w-lg', xl: 'max-w-xl' };

function show(dialog: HTMLDialogElement) {
  if (dialog.open) {
    return;
  }

  // jsdom no implementa los diálogos modales.
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}

function hide(dialog: HTMLDialogElement) {
  if (typeof dialog.close === 'function') {
    dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

/**
 * Diálogo modal sobre `<dialog>`: el resto de la página queda inerte. Mueve el foco al primer
 * campo, lo mantiene con Tab y lo devuelve al elemento que lo abrió. La cabecera y las acciones
 * quedan fijas y solo se desplaza el cuerpo. Un toque afuera no lo cierra, para no perder lo escrito.
 */
export function ModalDialog({
  titleId,
  descriptionId,
  open = true,
  locked = false,
  role = 'dialog',
  size = 'lg',
  onClose,
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;

    if (!open || !dialog) {
      return;
    }

    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));

    show(dialog);

    // El botón de cerrar es el último recurso: primero, lo que la persona vino a completar.
    (
      controls.find((control) => !control.hasAttribute('data-modal-close')) ??
      controls[0] ??
      panelRef.current
    )?.focus();

    return () => {
      hide(dialog);

      if (previous?.isConnected) {
        previous.focus();
      }
    };
  }, [open]);

  // El botón que inició la operación queda deshabilitado y perdería el foco.
  useEffect(() => {
    if (open && locked) {
      panelRef.current?.focus();
    }
  }, [open, locked]);

  // El teclado virtual tapa la página sin achicarla: el diálogo ocupa solo lo que queda a la vista.
  useEffect(() => {
    const viewport = window.visualViewport;
    const dialog = dialogRef.current;

    if (!open || !viewport || !dialog) {
      return;
    }

    const fit = () => {
      // Con el zoom de dos dedos la persona recorre el diálogo: no hay que achicarlo.
      const zoomed = viewport.scale > 1.01;

      dialog.style.height = zoomed ? '' : `${viewport.height}px`;
      dialog.style.top = zoomed ? '' : `${viewport.offsetTop}px`;
    };

    const resize = () => {
      fit();

      const active = document.activeElement;

      if (active !== panelRef.current && panelRef.current?.contains(active)) {
        active?.scrollIntoView({ block: 'nearest' });
      }
    };

    fit();
    viewport.addEventListener('resize', resize);
    viewport.addEventListener('scroll', fit);

    return () => {
      viewport.removeEventListener('resize', resize);
      viewport.removeEventListener('scroll', fit);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      // Un control del diálogo ya usó la tecla; por ejemplo, para cerrar su lista.
      if (event.defaultPrevented) {
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();

        if (!locked) {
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
  }, [open, locked, onClose]);

  return (
    <dialog
      ref={dialogRef}
      role={role}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();

        if (!locked) {
          onClose();
        }
      }}
      onClose={() => {
        const dialog = dialogRef.current;

        // El navegador puede cerrarlo sin dejar evitarlo; por ejemplo, con el gesto de volver.
        if (!open || !dialog || dialog.open) {
          return;
        }

        if (locked) {
          show(dialog);
        } else {
          onClose();
        }
      }}
      className="fixed inset-x-0 top-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-canvas/80 p-0 text-text-primary backdrop-blur-[2px] [container-type:size] backdrop:bg-transparent"
    >
      <div className="flex h-full items-center justify-center px-5 py-4 sm:py-8 [@container_(max-width:360px)]:px-3 [@container_(max-height:480px)]:py-2">
        <div
          ref={panelRef}
          tabIndex={-1}
          className={`flex max-h-full w-full flex-col overflow-hidden rounded-card border border-border bg-surface outline-none [@container_(max-height:300px)]:overflow-y-auto ${SIZES[size]}`}
        >
          {children}
        </div>
      </div>
    </dialog>
  );
}

export interface ModalHeaderProps {
  /** Agrega el botón de cerrar. */
  onClose?: () => void;
  closeLabel?: string;
  closeDisabled?: boolean;
  /** Línea que la separa del cuerpo, para los formularios largos. */
  divided?: boolean;
  children: ReactNode;
}

/** Cabecera fija. */
export function ModalHeader({
  onClose,
  closeLabel = 'Cerrar',
  closeDisabled = false,
  divided = false,
  children,
}: ModalHeaderProps) {
  return (
    <div
      className={`flex shrink-0 items-start justify-between gap-4 px-6 sm:px-8 [@container_(max-width:360px)]:px-4 [@container_(max-height:480px)]:pt-3 [@container_(max-height:480px)]:pb-2 ${
        divided ? 'border-b border-border pt-5 pb-4' : 'pt-6 pb-5 sm:pt-8'
      }`}
    >
      <div className="min-w-0">{children}</div>
      {onClose && (
        <button
          type="button"
          data-modal-close
          aria-label={closeLabel}
          disabled={closeDisabled}
          onClick={onClose}
          className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-raised hover:text-text-primary disabled:opacity-45"
        >
          <Icon name="close" />
        </button>
      )}
    </div>
  );
}

export interface ModalBodyProps {
  className?: string;
  children: ReactNode;
}

/** Lo único que se desplaza. En una pantalla bajísima se desplaza el diálogo entero. */
export function ModalBody({ className = 'py-1', children }: ModalBodyProps) {
  return (
    <div
      className={`min-h-0 overflow-y-auto overscroll-contain px-6 sm:px-8 [@container_(max-width:360px)]:px-4 [@container_(max-height:300px)]:shrink-0 [@container_(max-height:300px)]:overflow-visible ${className}`}
    >
      {children}
    </div>
  );
}

export interface ModalFooterProps {
  divided?: boolean;
  children: ReactNode;
}

/** Acciones siempre a la vista. */
export function ModalFooter({ divided = false, children }: ModalFooterProps) {
  return (
    <div
      className={`flex shrink-0 flex-wrap justify-end gap-3 px-6 sm:px-8 [@container_(max-width:360px)]:px-4 [@container_(max-height:480px)]:pt-2 [@container_(max-height:480px)]:pb-3 ${
        divided ? 'border-t border-border py-4' : 'pt-4 pb-6 sm:pb-8'
      }`}
    >
      {children}
    </div>
  );
}

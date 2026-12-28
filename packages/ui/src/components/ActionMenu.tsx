import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { Icon, type IconName } from './Icon';

export interface ActionMenuItem {
  label: string;
  onSelect: () => void;
  icon?: IconName;
  tone?: 'danger';
  /** La opción lleva a la página que ya está abierta. */
  current?: boolean;
}

export interface ActionMenuProps {
  /** Nombre accesible del botón que abre el menú. */
  label: string;
  /** Contenido visible del botón. */
  trigger: ReactNode;
  items: readonly ActionMenuItem[];
  /** Información no interactiva sobre las acciones. */
  header?: ReactNode;
  disabled?: boolean;
  triggerClassName?: string;
  /** Hacia dónde se abre; `top` es para barras fijas al pie. */
  placement?: 'bottom' | 'top';
}

/**
 * Menú de acciones sin dependencias. Flechas, Inicio y Fin recorren las opciones; Escape, Tab o un
 * toque afuera lo cierran. Al elegir, el foco vuelve al botón antes de ejecutar la acción, para que
 * un diálogo abierto desde acá lo devuelva a un elemento que sigue en pantalla.
 */
export function ActionMenu({
  label,
  trigger,
  items,
  header,
  disabled = false,
  triggerClassName = '',
  placement = 'bottom',
}: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const expanded = open && !disabled;

  function options() {
    return Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
  }

  useEffect(() => {
    if (!expanded) {
      return;
    }

    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();

    function handlePointerDown(event: Event) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [expanded]);

  function close() {
    triggerRef.current?.focus();
    setOpen(false);
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }

    if (event.key === 'Tab') {
      // Desde el botón, la tabulación sigue su orden normal.
      close();
      return;
    }

    const list = options();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const next = {
      ArrowDown: (index + 1) % list.length,
      ArrowUp: (index - 1 + list.length) % list.length,
      Home: 0,
      End: list.length - 1,
    }[event.key];

    if (next !== undefined) {
      event.preventDefault();
      list[next]?.focus();
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={expanded}
        aria-controls={expanded ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={`inline-flex size-10 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-raised hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45 ${triggerClassName}`}
      >
        {trigger}
      </button>

      {expanded && (
        <div
          className={`absolute ${placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-1'} right-0 z-30 w-48 rounded-lg border border-border bg-surface-raised p-1 shadow-lg shadow-black/40`}
        >
          {header && <div className="border-b border-border px-3 py-2">{header}</div>}
          <div ref={menuRef} id={menuId} role="menu" aria-label={label} onKeyDown={handleKeyDown}>
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                aria-current={item.current ? 'page' : undefined}
                onClick={() => {
                  close();
                  item.onSelect();
                }}
                className={`flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm font-semibold hover:bg-subtle focus:bg-subtle ${
                  item.tone === 'danger'
                    ? 'text-danger'
                    : item.current
                      ? 'text-accent'
                      : 'text-text-primary'
                }`}
              >
                {item.icon && <Icon name={item.icon} className="size-4" />}
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

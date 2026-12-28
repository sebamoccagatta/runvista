import { ActionMenu, BrandMark, Icon } from '@runvista/ui';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';

import wodenIsotype from '../../assets/woden/woden-isotipo-blanco.svg';
import { AuthControls } from '../../components/AuthControls';
import { LIBRARY_STATUS_COLORS } from '../library/status-colors';
import { RUN_STATUS_LABELS, type Run } from '../types';
import {
  ADVENTURE_SECTIONS,
  TOOL_SECTIONS,
  readSidebarCollapsed,
  saveSidebarCollapsed,
  studioPath,
  type StudioSection,
} from './studio-navigation';

interface StudioShellProps {
  /** Sin partida (cargando, error, sin sesión) solo se ve la cabecera, con la salida a la biblioteca. */
  run: Run | null;
  isOwner: boolean;
  children: ReactNode;
}

function Signature({ className, labelClassName }: { className: string; labelClassName?: string }) {
  return (
    <a
      href="https://www.instagram.com/createdbywoden/"
      target="_blank"
      rel="noopener noreferrer"
      title="Created by Woden"
      className={`min-h-11 items-center gap-3 rounded-lg px-3 text-xs text-text-secondary hover:text-text-primary ${className}`}
    >
      <img src={wodenIsotype} alt="" width={16} height={16} className="mx-0.5 shrink-0" />
      <span className={labelClassName}>Created by Woden</span>
    </a>
  );
}

function SidebarLink({
  runId,
  section,
  collapsed,
}: {
  runId: string;
  section: StudioSection;
  collapsed: boolean;
}) {
  return (
    <NavLink
      to={studioPath(runId, section.path)}
      end={section.path === ''}
      title={section.label}
      className="group relative flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-semibold text-text-secondary transition-colors hover:bg-surface-raised hover:text-text-primary aria-[current=page]:bg-subtle aria-[current=page]:text-accent"
    >
      {/* El fondo corta la línea de la ruta detrás del ícono, como un hito. */}
      <span className="rounded-full bg-surface py-1 transition-colors group-hover:bg-surface-raised group-aria-[current=page]:bg-subtle">
        <Icon name={section.icon} />
      </span>
      <span className={collapsed ? 'sr-only' : 'sr-only lg:not-sr-only'}>{section.label}</span>
    </NavLink>
  );
}

function Sidebar({
  run,
  isOwner,
  collapsed,
  onToggle,
}: {
  run: Run;
  isOwner: boolean;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const groupLabel = collapsed
    ? 'sr-only'
    : 'sr-only text-xs font-semibold text-text-secondary lg:not-sr-only lg:mb-2 lg:px-3';

  return (
    <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] flex-col gap-5 overflow-y-auto border-r border-border bg-surface px-2.5 py-5 md:flex">
      <nav aria-labelledby="studio-adventure">
        <p id="studio-adventure" className={groupLabel}>
          Tu aventura
        </p>
        <div className="relative">
          <span
            aria-hidden="true"
            className="absolute top-5 bottom-5 left-[21px] border-l-2 border-dashed border-brand/50"
          />
          <ul className="space-y-1">
            {ADVENTURE_SECTIONS.map((section) => (
              <li key={section.path}>
                <SidebarLink runId={run.id} section={section} collapsed={collapsed} />
              </li>
            ))}
          </ul>
        </div>
      </nav>

      {isOwner && (
        <nav aria-labelledby="studio-tools" className="border-t border-border pt-5">
          <p id="studio-tools" className={groupLabel}>
            Herramientas
          </p>
          <ul className="space-y-1">
            {TOOL_SECTIONS.map((section) => (
              <li key={section.path}>
                <SidebarLink runId={run.id} section={section} collapsed={collapsed} />
              </li>
            ))}
          </ul>
        </nav>
      )}

      <div className="mt-auto flex flex-col border-t border-border pt-3">
        {/* Entre 768 y 1023 px la barra siempre está contraída: no hay nada que alternar. */}
        <button
          type="button"
          title={collapsed ? 'Expandir menú' : 'Contraer menú'}
          onClick={onToggle}
          className="hidden min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-semibold text-text-secondary hover:bg-surface-raised hover:text-text-primary lg:flex"
        >
          <Icon name="sidebar" />
          <span className={collapsed ? 'sr-only' : ''}>
            {collapsed ? 'Expandir menú' : 'Contraer menú'}
          </span>
        </button>
        <Signature
          className="flex"
          labelClassName={collapsed ? 'sr-only' : 'sr-only lg:not-sr-only'}
        />
      </div>
    </aside>
  );
}

function MobileNav({ run, isOwner }: { run: Run; isOwner: boolean }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const inTools = TOOL_SECTIONS.some(({ path }) => pathname === studioPath(run.id, path));

  const item =
    'flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-lg text-xs font-semibold';

  return (
    <nav
      aria-label="Secciones de la partida"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:hidden"
    >
      <ul className="flex gap-1">
        {ADVENTURE_SECTIONS.map((section) => (
          <li key={section.path} className="min-w-0 flex-1">
            <NavLink
              to={studioPath(run.id, section.path)}
              end={section.path === ''}
              className={`${item} text-text-secondary aria-[current=page]:bg-subtle aria-[current=page]:text-accent`}
            >
              <Icon name={section.icon} />
              {section.label}
            </NavLink>
          </li>
        ))}
        {isOwner && (
          <li className="min-w-0 flex-1">
            <ActionMenu
              label="Más herramientas"
              placement="top"
              triggerClassName={`h-14! w-full! flex-col gap-0.5 text-xs font-semibold ${inTools ? 'bg-subtle text-accent!' : ''}`}
              trigger={
                <>
                  <Icon name="more" className="[stroke-width:3]" />
                  Más
                </>
              }
              items={TOOL_SECTIONS.map((section) => ({
                label: section.label,
                icon: section.icon,
                current: pathname === studioPath(run.id, section.path),
                onSelect: () => navigate(studioPath(run.id, section.path)),
              }))}
            />
          </li>
        )}
      </ul>
    </nav>
  );
}

export function StudioShell({ run, isOwner, children }: StudioShellProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed);

  // Cada sección es una página: empieza arriba, no donde quedó la anterior.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  function toggle() {
    saveSidebarCollapsed(!collapsed);
    setCollapsed(!collapsed);
  }

  return (
    <div className="runvista-shell studio-shell">
      <a href="#main-content" className="site-skip-link">
        Saltar al contenido
      </a>

      <header className="sticky top-0 z-40 flex min-h-16 items-center justify-between gap-4 border-b border-border bg-canvas px-4 py-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/"
            aria-label="Runvista — Inicio"
            className="hidden rounded-lg text-brand md:block"
          >
            <BrandMark />
          </Link>
          <Link
            to="/app"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg text-sm font-semibold text-text-secondary hover:text-text-primary md:px-2"
          >
            <Icon name="arrow-left" className="size-4" />
            <span className="sr-only md:not-sr-only">Mis partidas</span>
          </Link>
          {run && (
            <div className="min-w-0 border-l border-border pl-3 sm:pl-4">
              <p
                title={run.title}
                className="truncate font-display text-base leading-tight font-semibold"
              >
                {run.title}
              </p>
              <p
                className={`mt-0.5 flex items-center gap-1.5 text-xs font-semibold ${LIBRARY_STATUS_COLORS[run.status]}`}
              >
                <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                {RUN_STATUS_LABELS[run.status]}
              </p>
            </div>
          )}
        </div>
        <div className="shrink-0">
          <AuthControls onHome={() => navigate('/')} />
        </div>
      </header>

      <div
        className={
          run
            ? `md:grid md:grid-cols-[64px_minmax(0,1fr)] ${collapsed ? '' : 'lg:grid-cols-[232px_minmax(0,1fr)]'}`
            : ''
        }
      >
        {run && <Sidebar run={run} isOwner={isOwner} collapsed={collapsed} onToggle={toggle} />}
        <div
          id="main-content"
          tabIndex={-1}
          className={`min-w-0 outline-none ${run ? 'pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0' : ''}`}
        >
          {children}
          <footer className={`flex justify-center py-2 ${run ? 'md:hidden' : ''}`}>
            <Signature className="inline-flex" />
          </footer>
        </div>
      </div>

      {run && <MobileNav run={run} isOwner={isOwner} />}
    </div>
  );
}

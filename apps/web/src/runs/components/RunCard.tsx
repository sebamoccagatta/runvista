import { Link } from 'react-router';

import { ActionMenu, Icon } from '@runvista/ui';

import { LIBRARY_STATUS_COLORS } from '../library/status-colors';
import type { LibraryView } from '../library/library-view';
import { RUN_STATUS_LABELS, formatRunDate, getRunRole, type Run } from '../types';

interface RunCardProps {
  run: Run;
  view?: LibraryView;
  /** Bloquea editar y eliminar; "Abrir" sigue disponible porque solo navega. */
  disabled?: boolean;
  onEdit: (run: Run) => void;
  onDelete: (run: Run) => void;
}

/**
 * Tarjeta de la biblioteca. Solo muestra datos del listado: no hace consultas por partida. El título
 * y la descripción se recortan a la vista; completos están en la página de la partida.
 */
export function RunCard({ run, view = 'grid', disabled = false, onEdit, onDelete }: RunCardProps) {
  const isOwner = getRunRole(run) === 'OWNER';
  const isList = view === 'list';

  const icon = (
    <span
      aria-hidden="true"
      className="flex size-9 items-center justify-center rounded-lg bg-surface-raised text-accent"
    >
      <Icon name={isOwner ? 'route' : 'users'} className="size-[18px]" />
    </span>
  );
  const role = <p className="text-xs text-text-muted">{isOwner ? 'Tu partida' : 'Colaborás'}</p>;
  const date = (
    <p className="flex items-center gap-1.5 text-xs whitespace-nowrap text-text-muted">
      <Icon name="clock" className="size-3.5" />
      <span>Actualizada el {formatRunDate(run.updatedAt)}</span>
    </p>
  );
  const status = (
    <p
      className={`flex items-center gap-2 text-xs font-semibold ${LIBRARY_STATUS_COLORS[run.status]}`}
    >
      <span aria-hidden="true" className="size-2 rounded-full bg-current" />
      {RUN_STATUS_LABELS[run.status]}
    </p>
  );
  const open = (
    <Link
      to={`/app/runs/${encodeURIComponent(run.id)}`}
      aria-label={`Abrir ${run.title}`}
      className="inline-flex min-h-10 items-center gap-2 rounded-lg text-sm font-bold whitespace-nowrap text-brand hover:text-brand-hover"
    >
      Abrir partida
      <Icon name="arrow-right" className="size-4" />
    </Link>
  );
  const menu = isOwner && (
    <ActionMenu
      label={`Acciones de ${run.title}`}
      trigger={<Icon name="more" className="size-5 [stroke-width:3]" />}
      disabled={disabled}
      items={[
        { label: 'Editar', onSelect: () => onEdit(run) },
        { label: 'Eliminar', tone: 'danger', onSelect: () => onDelete(run) },
      ]}
    />
  );
  const description = run.description && (
    <p
      className={`text-sm leading-5 break-words text-text-secondary ${
        isList ? 'line-clamp-1' : 'mt-3 line-clamp-2'
      }`}
    >
      {run.description}
    </p>
  );
  const surface =
    'h-full min-w-0 rounded-card border border-border bg-surface transition-colors hover:border-subtle';

  if (isList) {
    return (
      <article
        className={`${surface} grid grid-cols-[auto_minmax(0,1fr)_2.5rem] items-center gap-x-4 gap-y-2 px-4 py-3 lg:min-h-20 lg:grid-cols-[auto_minmax(0,1fr)_14rem_7rem_8.5rem_2.5rem]`}
      >
        {icon}
        <div className="min-w-0">
          <h2 className="line-clamp-2 font-display text-base font-semibold break-words text-text-primary lg:line-clamp-1 lg:break-all">
            {run.title}
          </h2>
          {description}
        </div>
        <div className="col-start-3 row-start-1 lg:col-start-6">{menu}</div>
        <div className="col-span-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 lg:contents">
          <div className="lg:col-start-3 lg:row-start-1">
            {role}
            {date}
          </div>
          <div className="lg:col-start-4 lg:row-start-1">{status}</div>
          <div className="lg:col-start-5 lg:row-start-1">{open}</div>
        </div>
      </article>
    );
  }

  return (
    <article className={`${surface} flex flex-col p-4`}>
      <div className="flex items-start gap-3">
        {icon}
        <div className="min-w-0 flex-1">
          {role}
          <h2 className="line-clamp-2 font-display text-[17px] leading-6 font-semibold break-words text-text-primary">
            {run.title}
          </h2>
        </div>
        {menu}
      </div>

      {description}

      <div className="mt-auto pt-3">
        {date}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
          {status}
          {open}
        </div>
      </div>
    </article>
  );
}

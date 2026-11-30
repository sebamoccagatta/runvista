import { Link } from 'react-router';

import { Icon, buttonStyles } from '@runvista/ui';

import {
  RUN_STATUS_LABELS,
  RUN_STATUS_STYLES,
  formatRunDate,
  getRunRole,
  type Run,
} from '../types';

interface RunCardProps {
  run: Run;
  disabled?: boolean;
  onEdit: (run: Run) => void;
  onDelete: (run: Run) => void;
}

export function RunCard({ run, disabled = false, onEdit, onDelete }: RunCardProps) {
  const isOwner = getRunRole(run) === 'OWNER';

  return (
    <article className="group grid min-w-0 gap-5 border-b border-border px-1 py-5 transition-colors last:border-b-0 sm:grid-cols-[auto_minmax(0,1fr)] lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:items-center">
      <div
        aria-hidden="true"
        className="flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-surface-raised text-accent"
      >
        <Icon name="gamepad" className="h-6 w-6" />
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="break-words font-display text-xl font-semibold text-text-primary">
            {run.title}
          </h2>
          <span
            className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${RUN_STATUS_STYLES[run.status]}`}
          >
            {RUN_STATUS_LABELS[run.status]}
          </span>
        </div>
        <p className="mt-1.5 line-clamp-2 break-words text-sm leading-6 text-text-secondary">
          {run.description || 'Esta partida todavía no tiene descripción.'}
        </p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
          <span>Creada el {formatRunDate(run.createdAt)}</span>
          <span className="inline-flex items-center gap-1.5">
            <Icon name={isOwner ? 'gamepad' : 'users'} className="h-3.5 w-3.5" />
            {isOwner ? 'Tu partida' : 'Colaborás'}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:col-start-2 lg:col-start-auto">
        {isOwner && (
          <>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onEdit(run)}
              aria-label={`Editar ${run.title}`}
              className={buttonStyles('ghost', 'sm')}
            >
              Editar
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onDelete(run)}
              aria-label={`Eliminar ${run.title}`}
              className={`${buttonStyles('ghost', 'sm')} text-danger! hover:bg-danger/10!`}
            >
              Eliminar
            </button>
          </>
        )}
        <Link
          to={`/app/runs/${encodeURIComponent(run.id)}`}
          aria-label={`Abrir ${run.title}`}
          className={`${buttonStyles('secondary', 'sm')} gap-2`}
        >
          Abrir partida
          <Icon name="arrow-right" className="h-4 w-4" />
        </Link>
      </div>
    </article>
  );
}

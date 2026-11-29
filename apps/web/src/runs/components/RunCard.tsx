import { Link } from 'react-router';

import { Card } from '@runvista/ui';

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
    <Card className="flex h-full flex-col gap-5">
      <div className="flex items-start justify-between gap-4">
        <div
          aria-hidden="true"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-surface-raised text-2xl text-accent"
        >
          ◇
        </div>

        <span
          className={`rounded-full border px-3 py-1 text-xs font-semibold ${RUN_STATUS_STYLES[run.status]}`}
        >
          {RUN_STATUS_LABELS[run.status]}
        </span>
      </div>

      <div className="min-w-0 flex-1">
        {!isOwner && (
          <span className="mb-2 inline-block rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
            Colaborás
          </span>
        )}

        <h2 className="break-words text-xl font-bold text-text-primary">{run.title}</h2>

        <p className="mt-3 line-clamp-3 min-h-12 break-words text-sm leading-6 text-text-secondary">
          {run.description || 'Esta partida todavía no tiene descripción.'}
        </p>
      </div>

      <div className="border-t border-white/10 pt-4">
        <p className="text-xs text-text-secondary">Creada el {formatRunDate(run.createdAt)}</p>

        <Link
          to={`/app/runs/${encodeURIComponent(run.id)}`}
          aria-label={`Abrir ${run.title}`}
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-brand px-4 text-sm font-bold text-white transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Abrir partida
        </Link>

        {isOwner && (
          <div className="mt-3 flex gap-3">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onEdit(run)}
              aria-label={`Editar ${run.title}`}
              className="inline-flex min-h-10 flex-1 items-center justify-center rounded-xl border border-white/15 px-3 text-sm font-semibold text-text-primary transition-colors hover:border-brand/50 hover:bg-brand/10 disabled:opacity-50"
            >
              Editar
            </button>

            <button
              type="button"
              disabled={disabled}
              onClick={() => onDelete(run)}
              aria-label={`Eliminar ${run.title}`}
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-red-400/20 px-3 text-sm font-semibold text-red-300 transition-colors hover:bg-red-400/10 disabled:opacity-50"
            >
              Eliminar
            </button>
          </div>
        )}
      </div>
    </Card>
  );
}

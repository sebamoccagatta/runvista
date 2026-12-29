import { buttonStyles } from '@runvista/ui';

export const RUN_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED', 'ABANDONED'] as const;

export type RunStatus = (typeof RUN_STATUSES)[number];

/** Rol de quien consulta dentro de ese run. El acceso se concede por run. */
export type RunRole = 'OWNER' | 'COLLABORATOR';

export interface Run {
  id: string;
  title: string;
  description: string | null;
  status: RunStatus;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  /** Lo envía la API. Si falta (respuestas viejas), se trata como dueño. */
  role?: RunRole;
}

export function getRunRole(run: Pick<Run, 'role'>): RunRole {
  return run.role ?? 'OWNER';
}

export interface CreateRunInput {
  /** Lo elige la web y se conserva en los reintentos. */
  id: string;
  title: string;
  description: string | null;
}

export interface UpdateRunInput {
  title?: string;
  description?: string | null;
  status?: RunStatus;
}

export const RUN_STATUS_LABELS: Record<RunStatus, string> = {
  DRAFT: 'Borrador',
  ACTIVE: 'En curso',
  PAUSED: 'Pausada',
  COMPLETED: 'Completada',
  ABANDONED: 'Abandonada',
};

export const RUN_STATUS_STYLES: Record<RunStatus, string> = {
  DRAFT: 'border-white/10 bg-white/5 text-text-secondary',
  ACTIVE: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300',
  PAUSED: 'border-amber-400/20 bg-amber-400/10 text-amber-300',
  COMPLETED: 'border-cyan-400/20 bg-cyan-400/10 text-cyan-300',
  ABANDONED: 'border-red-400/20 bg-red-400/10 text-red-300',
};

export const primaryButton = buttonStyles('primary');

export const secondaryButton = buttonStyles('secondary');

export const inputStyles =
  'w-full rounded-xl border border-white/15 bg-canvas px-4 py-3 ' +
  'text-sm text-text-primary placeholder:text-text-muted ' +
  'focus:border-accent focus:outline-none disabled:opacity-60';

export function formatRunDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Fecha no disponible';
  }

  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

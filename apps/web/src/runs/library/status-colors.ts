import type { RunStatus } from '../types';

/** Colores de estado de la biblioteca, sobre los tokens del tema. Siempre van junto al texto. */
export const LIBRARY_STATUS_COLORS: Record<RunStatus, string> = {
  DRAFT: 'text-text-muted',
  ACTIVE: 'text-success',
  PAUSED: 'text-brand',
  COMPLETED: 'text-accent',
  ABANDONED: 'text-danger',
};

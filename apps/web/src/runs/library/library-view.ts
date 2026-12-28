import { getRunRole, type Run } from '../types';

export const LIBRARY_FILTERS = ['all', 'OWNER', 'COLLABORATOR'] as const;

export type LibraryFilter = (typeof LIBRARY_FILTERS)[number];

export type LibraryView = 'grid' | 'list';

export const LIBRARY_VIEW_STORAGE_KEY = 'runvista-library-view';

export const LIBRARY_FILTER_LABELS: Record<LibraryFilter, string> = {
  all: 'Todas',
  OWNER: 'Propias',
  COLLABORATOR: 'Compartidas',
};

/** Filtra por rol y por texto, sin cambiar el orden que entrega la API (última actualización). */
export function filterLibraryRuns(
  runs: readonly Run[],
  { filter, query }: { filter: LibraryFilter; query: string },
): Run[] {
  const needle = query.trim().toLocaleLowerCase('es');

  return runs.filter((run) => {
    if (filter !== 'all' && getRunRole(run) !== filter) {
      return false;
    }

    if (needle === '') {
      return true;
    }

    return `${run.title} ${run.description ?? ''}`.toLocaleLowerCase('es').includes(needle);
  });
}

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    // Sin almacenamiento (modo privado estricto, cookies bloqueadas): se usa la vista por defecto.
    return null;
  }
}

export function readLibraryView(storage: Storage | null = browserStorage()): LibraryView {
  try {
    return storage?.getItem(LIBRARY_VIEW_STORAGE_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

export function saveLibraryView(view: LibraryView, storage: Storage | null = browserStorage()) {
  try {
    storage?.setItem(LIBRARY_VIEW_STORAGE_KEY, view);
  } catch {
    // La preferencia es un detalle: si no se puede guardar, la vista cambia igual.
  }
}

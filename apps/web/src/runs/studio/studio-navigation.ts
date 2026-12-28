import type { IconName } from '@runvista/ui';

export interface StudioSection {
  /** Segmento de la URL dentro de la partida; vacío para el Resumen. */
  path: string;
  label: string;
  icon: IconName;
}

export const ADVENTURE_SECTIONS: readonly StudioSection[] = [
  { path: '', label: 'Resumen', icon: 'route' },
  { path: 'pokemon', label: 'Pokémon', icon: 'ball' },
  { path: 'progress', label: 'Progreso', icon: 'award' },
];

/** Solo para el dueño: la API rechaza estas secciones a los colaboradores. */
export const TOOL_SECTIONS: readonly StudioSection[] = [
  { path: 'overlays', label: 'Overlays', icon: 'monitor' },
  { path: 'settings', label: 'Configuración', icon: 'settings' },
  { path: 'collaborators', label: 'Colaboradores', icon: 'users' },
];

export function studioPath(runId: string, section = ''): string {
  const base = `/app/runs/${encodeURIComponent(runId)}`;

  return section ? `${base}/${section}` : base;
}

/** Anclas de cuando toda la partida era una sola página. */
const LEGACY_ANCHORS = new Map([
  ['#equipo-partida', 'pokemon'],
  ['#registrar-pokemon', 'pokemon'],
  ['#progreso-partida', 'progress'],
]);

/** Sección de un ancla vieja. Sin equivalente propio (administración), corresponde el Resumen. */
export function legacyAnchorSection(hash: string): string | undefined {
  return LEGACY_ANCHORS.get(hash);
}

export const SIDEBAR_STORAGE_KEY = 'runvista-studio-sidebar';

export function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'collapsed';
  } catch {
    // Sin almacenamiento, la navegación empieza expandida.
    return false;
  }
}

export function saveSidebarCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? 'collapsed' : 'expanded');
  } catch {
    // La preferencia es un detalle: el cambio se ve igual.
  }
}

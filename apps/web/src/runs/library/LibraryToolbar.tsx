import { Icon, type IconName } from '@runvista/ui';

import {
  LIBRARY_FILTERS,
  LIBRARY_FILTER_LABELS,
  type LibraryFilter,
  type LibraryView,
} from './library-view';

export type LibraryCounts = Record<LibraryFilter, number>;

interface LibraryToolbarProps {
  filter: LibraryFilter;
  counts: LibraryCounts;
  query: string;
  view: LibraryView;
  onFilterChange: (filter: LibraryFilter) => void;
  onQueryChange: (query: string) => void;
  onViewChange: (view: LibraryView) => void;
}

const VIEWS: ReadonlyArray<{ value: LibraryView; label: string; icon: IconName }> = [
  { value: 'grid', label: 'Cuadrícula', icon: 'library' },
  { value: 'list', label: 'Lista', icon: 'list' },
];

export function LibraryToolbar({
  filter,
  counts,
  query,
  view,
  onFilterChange,
  onQueryChange,
  onViewChange,
}: LibraryToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border pb-3">
      <div
        role="group"
        aria-label="Filtrar partidas"
        className="flex basis-full flex-wrap gap-1 md:basis-auto"
      >
        {LIBRARY_FILTERS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => onFilterChange(value)}
            className={`min-h-10 rounded-lg px-3 text-sm font-semibold transition-colors ${
              filter === value
                ? 'bg-surface-raised text-text-primary shadow-[inset_0_-2px_0_var(--color-accent)]'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {LIBRARY_FILTER_LABELS[value]}
            <span className="ml-2 text-text-muted">{counts[value]}</span>
          </button>
        ))}
      </div>

      <div className="relative min-w-0 flex-1 md:ml-auto md:max-w-72">
        <label htmlFor="library-search" className="sr-only">
          Buscar partida
        </label>
        <Icon
          name="search"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-muted"
        />
        <input
          id="library-search"
          type="search"
          value={query}
          placeholder="Buscar partida…"
          onChange={(event) => onQueryChange(event.target.value)}
          className="h-10 w-full rounded-lg border border-border bg-canvas pr-3 pl-9 text-sm text-text-primary placeholder:text-text-muted"
        />
      </div>

      <div role="group" aria-label="Forma de ver las partidas" className="flex gap-1">
        {VIEWS.map(({ value, label, icon }) => (
          <button
            key={value}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={view === value}
            onClick={() => onViewChange(value)}
            className={`inline-flex size-10 items-center justify-center rounded-lg border transition-colors ${
              view === value
                ? 'border-border bg-surface-raised text-text-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            <Icon name={icon} className="size-[18px]" />
          </button>
        ))}
      </div>
    </div>
  );
}

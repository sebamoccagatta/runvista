import type { LibraryView } from './library-view';

/** Esqueleto de carga con la misma forma que la vista elegida, para que nada salte al llegar. */
export function LibrarySkeleton({ view }: { view: LibraryView }) {
  return (
    <div role="status" aria-label="Cargando partidas" className="space-y-3 sm:space-y-4">
      <div aria-hidden="true" className="h-10 animate-pulse rounded-lg bg-surface" />
      <div
        aria-hidden="true"
        className={
          view === 'list' ? 'flex flex-col gap-3' : 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3'
        }
      >
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className={`animate-pulse rounded-card bg-surface ${view === 'list' ? 'h-20' : 'h-52'}`}
          />
        ))}
      </div>
    </div>
  );
}

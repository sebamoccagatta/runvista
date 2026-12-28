import { describe, expect, it } from 'vitest';

import type { Run } from '../types';
import {
  LIBRARY_VIEW_STORAGE_KEY,
  filterLibraryRuns,
  readLibraryView,
  saveLibraryView,
} from './library-view';

const base = {
  ownerId: 'owner-1',
  createdAt: '2026-11-21T20:00:00.000Z',
  updatedAt: '2026-11-21T20:00:00.000Z',
  status: 'DRAFT' as const,
};

const runs: Run[] = [
  { ...base, id: '1', title: 'Pokémon Esmeralda', description: 'Nuzlocke', role: 'OWNER' },
  { ...base, id: '2', title: 'Pokémon Y', description: null, role: 'COLLABORATOR' },
  { ...base, id: '3', title: 'Randomlocke', description: 'Equipo al azar', role: 'OWNER' },
];

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));

  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

function brokenStorage(): Storage {
  const fail = () => {
    throw new DOMException('denied', 'SecurityError');
  };

  return { ...memoryStorage(), getItem: fail, setItem: fail };
}

describe('filterLibraryRuns', () => {
  it('keeps the order received from the API', () => {
    const result = filterLibraryRuns(runs, { filter: 'all', query: '' });

    expect(result.map((run) => run.id)).toEqual(['1', '2', '3']);
  });

  it('separates owned runs from shared ones', () => {
    expect(filterLibraryRuns(runs, { filter: 'OWNER', query: '' }).map((run) => run.id)).toEqual([
      '1',
      '3',
    ]);

    expect(
      filterLibraryRuns(runs, { filter: 'COLLABORATOR', query: '' }).map((run) => run.id),
    ).toEqual(['2']);
  });

  it('searches titles and descriptions ignoring case and surrounding spaces', () => {
    expect(
      filterLibraryRuns(runs, { filter: 'all', query: '  NUZ ' }).map((run) => run.id),
    ).toEqual(['1']);
  });

  it('combines the role filter with the search', () => {
    expect(
      filterLibraryRuns(runs, { filter: 'COLLABORATOR', query: 'pokémon' }).map((run) => run.id),
    ).toEqual(['2']);
  });

  it('returns nothing when no run matches', () => {
    expect(filterLibraryRuns(runs, { filter: 'all', query: 'inexistente' })).toEqual([]);
  });
});

describe('library view preference', () => {
  it('defaults to the grid when nothing was saved', () => {
    expect(readLibraryView(memoryStorage())).toBe('grid');
  });

  it('restores the saved view', () => {
    const storage = memoryStorage();

    saveLibraryView('list', storage);

    expect(storage.getItem(LIBRARY_VIEW_STORAGE_KEY)).toBe('list');
    expect(readLibraryView(storage)).toBe('list');
  });

  it('ignores unknown stored values', () => {
    expect(readLibraryView(memoryStorage({ [LIBRARY_VIEW_STORAGE_KEY]: 'tabla' }))).toBe('grid');
  });

  it('does not throw when storage is unavailable', () => {
    expect(readLibraryView(brokenStorage())).toBe('grid');
    expect(() => saveLibraryView('list', brokenStorage())).not.toThrow();
  });
});

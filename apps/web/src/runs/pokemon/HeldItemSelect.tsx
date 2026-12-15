import { useMemo, useState } from 'react';

import { HELD_ITEMS, getHeldItem, type HeldItem } from '@runvista/pokemon/held-items';

interface HeldItemSelectProps {
  id: string;
  value: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
}

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const collator = new Intl.Collator('es', { sensitivity: 'base' });

/** Agrupa los objetos por categoría. Categorías y objetos salen en orden alfabético. */
function groupByCategory(items: readonly HeldItem[]): [string, HeldItem[]][] {
  const groups = new Map<string, HeldItem[]>();

  for (const item of items) {
    groups.set(item.category, [...(groups.get(item.category) ?? []), item]);
  }

  return [...groups]
    .sort(([a], [b]) => collator.compare(a, b))
    .map(([category, list]) => [
      category,
      [...list].sort((a, b) => collator.compare(a.name, b.name)),
    ]);
}

export function HeldItemSelect({ id, value, onChange, disabled = false }: HeldItemSelectProps) {
  const [query, setQuery] = useState('');
  const selected = value ? getHeldItem(value) : undefined;

  const groups = useMemo(() => {
    const term = normalize(query.trim());
    const matches = term
      ? HELD_ITEMS.filter((item) => normalize(item.name).includes(term))
      : HELD_ITEMS;

    return groupByCategory(matches);
  }, [query]);

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-semibold">
        Objeto equipado
      </label>

      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-surface-raised"
        >
          {selected ? (
            <img src={selected.imageUrl} alt="" className="h-8 w-8 object-contain" />
          ) : (
            <span className="text-xs text-text-secondary">—</span>
          )}
        </span>

        <div className="grid w-full gap-2">
          <input
            type="search"
            aria-label="Buscar objeto"
            placeholder="Buscar objeto…"
            value={query}
            disabled={disabled}
            onChange={(event) => setQuery(event.target.value)}
            className="min-h-10 w-full rounded-xl border border-white/10 bg-surface-raised px-3 text-sm text-text-primary outline-none focus:border-accent disabled:opacity-60"
          />

          <select
            id={id}
            value={value ?? ''}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value === '' ? null : event.target.value)}
            className="min-h-12 w-full rounded-xl border border-white/10 bg-surface-raised px-3 text-sm text-text-primary outline-none focus:border-accent disabled:opacity-60"
          >
            <option value="">Sin objeto</option>

            {groups.map(([category, items]) => (
              <optgroup key={category} label={category}>
                {items.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}

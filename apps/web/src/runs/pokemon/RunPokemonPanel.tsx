import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@runvista/ui';

import { getPokeBall } from '@runvista/pokemon/pokeballs';
import { getPokemonSpecies } from '@runvista/pokemon/species';
import { getPokemonVariety } from '@runvista/pokemon/varieties';

import { CreatePokemonForm } from './CreatePokemonForm';
import { EditPokemonDialog } from './EditPokemonDialog';
import { PokemonSprite } from './PokemonSprite';
import {
  getPokemonErrorMessage,
  listRunPokemon,
  moveRunPokemon,
  type MovePokemonInput,
  type RunPokemon,
} from './pokemon.api';

import { ObsAutoUpdateNotice } from './ObsAutoUpdateNotice';

interface RunPokemonPanelProps {
  runId: string;
  /**
   * Avisa cada vez que cambia la lista (carga, alta, edición o movimiento), para
   * que otros paneles de la página usen los datos actuales sin volver a consultar.
   * Debe ser una referencia estable.
   */
  onPokemonChange?: (pokemon: RunPokemon[]) => void;
  /**
   * Sube cuando otra persona cambió los Pokémon de la partida. Cada cambio vuelve a pedir
   * la lista, en silencio: no muestra "Cargando" ni reemplaza lo que ya se ve por un error.
   */
  refreshKey?: number;
  /** Progress is placed beside the team workflow, before storage and registration. */
  afterTeam?: ReactNode;
}

const TEAM_SLOTS = [1, 2, 3, 4, 5, 6] as const;

function getPokemonFormName(pokemon: RunPokemon): string {
  const variety = pokemon.pokemonId != null ? getPokemonVariety(pokemon.pokemonId) : undefined;

  return (
    variety?.displayName ??
    getPokemonSpecies(pokemon.speciesId)?.displayName ??
    `Pokémon #${pokemon.speciesId}`
  );
}

function getPokemonName(pokemon: RunPokemon): string {
  return pokemon.nickname || getPokemonFormName(pokemon);
}

interface PokemonCardProps {
  pokemon: RunPokemon;
  occupiedSlots: readonly number[];
  moving: boolean;
  onMove: (pokemon: RunPokemon, input: MovePokemonInput) => void;
  onEdit: (pokemon: RunPokemon) => void;
}

function PokemonCard({ pokemon, occupiedSlots, moving, onMove, onEdit }: PokemonCardProps) {
  const displayName = getPokemonName(pokemon);
  const formName = getPokemonFormName(pokemon);

  const hasNickname = Boolean(pokemon.nickname?.trim());
  const isFainted = pokemon.status === 'FAINTED';

  return (
    <article
      className={`group flex h-full min-w-0 flex-col overflow-hidden rounded-xl border bg-surface transition-colors ${
        isFainted ? 'border-danger/25' : pokemon.isShiny ? 'border-accent/30' : 'border-white/10'
      }`}
    >
      <div className="relative flex min-h-28 items-center justify-center overflow-hidden bg-surface-raised/70 px-3 py-4">
        <button
          type="button"
          aria-label={`Editar ${displayName}`}
          onClick={() => onEdit(pokemon)}
          disabled={moving}
          className="absolute right-2 top-2 z-10 flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-canvas/80 text-text-secondary transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
        >
          <Icon name="settings" className="h-4 w-4" />
        </button>
        <PokemonSprite
          speciesId={pokemon.speciesId}
          pokemonId={pokemon.pokemonId ?? null}
          isShiny={pokemon.isShiny}
          size="md"
          loading="lazy"
          className={
            isFainted
              ? 'grayscale opacity-65'
              : 'transition-transform duration-200 group-hover:scale-105'
          }
        />

        {pokemon.pokeBall && getPokeBall(pokemon.pokeBall) && (
          <img
            src={getPokeBall(pokemon.pokeBall)?.imageUrl}
            alt={`Poké Ball: ${getPokeBall(pokemon.pokeBall)?.name}`}
            title={getPokeBall(pokemon.pokeBall)?.name}
            loading="lazy"
            className="absolute bottom-2 left-2 h-6 w-6 object-contain"
          />
        )}

        {pokemon.isShiny && (
          <span
            aria-label="Shiny"
            title="Pokémon shiny"
            className="absolute left-2 top-2 rounded-md border border-accent/30 bg-canvas/85 px-2 py-1 text-xs text-accent"
          >
            ✨
          </span>
        )}

        {isFainted && (
          <span className="absolute bottom-2 right-2 rounded-md border border-danger/30 bg-canvas/85 px-2 py-1 text-xs font-bold text-danger">
            Baja
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <h4
              className="min-w-0 truncate text-sm font-bold text-text-primary sm:text-base"
              title={displayName}
            >
              {displayName}
            </h4>
          </div>

          {hasNickname && <p className="truncate text-xs text-text-secondary">{formName}</p>}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-secondary">
            <span>#{String(pokemon.speciesId).padStart(4, '0')}</span>

            {pokemon.level !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>Nv. {pokemon.level}</span>
              </>
            )}
          </div>
        </div>

        <label className="mt-auto block min-w-0 space-y-1.5">
          <span className="block text-xs font-medium text-text-secondary">Mover Pokémon</span>

          <select
            aria-label={`Mover ${displayName}`}
            value=""
            disabled={moving}
            onChange={(event) => {
              const destination = event.target.value;

              if (destination === 'BOX') {
                onMove(pokemon, { status: 'BOX' });
                return;
              }

              if (destination === 'FAINTED') {
                onMove(pokemon, { status: 'FAINTED' });
                return;
              }

              if (destination.startsWith('TEAM:')) {
                const teamSlot = Number(destination.slice('TEAM:'.length));

                if (Number.isInteger(teamSlot) && teamSlot >= 1 && teamSlot <= 6) {
                  onMove(pokemon, {
                    status: 'TEAM',
                    teamSlot,
                  });
                }
              }
            }}
            className="min-h-10 w-full min-w-0 rounded-lg border border-white/10 bg-surface px-2 text-xs text-text-primary outline-none transition-colors hover:border-white/20 focus:border-accent disabled:opacity-50 sm:px-3 sm:text-xs"
          >
            <option value="">Mover a...</option>

            <option value="BOX" disabled={pokemon.status === 'BOX'}>
              Caja
            </option>

            <option value="FAINTED" disabled={pokemon.status === 'FAINTED'}>
              Bajas
            </option>

            {TEAM_SLOTS.map((slot) => (
              <option key={slot} value={`TEAM:${slot}`} disabled={occupiedSlots.includes(slot)}>
                Equipo · Posición {slot}
              </option>
            ))}
          </select>
        </label>
      </div>
    </article>
  );
}

interface EmptyTeamSlotProps {
  slot: number;
}

function EmptyTeamSlot({ slot }: EmptyTeamSlotProps) {
  return (
    <div className="flex h-full min-h-56 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-surface/30 p-3 text-center">
      <Icon name="plus" className="h-5 w-5 text-text-muted" />

      <p className="text-xs font-semibold text-text-secondary">Posición {slot} libre</p>
    </div>
  );
}

function RunPokemonPanelContent({
  runId,
  onPokemonChange,
  refreshKey = 0,
  afterTeam,
}: RunPokemonPanelProps) {
  const [pokemon, setPokemon] = useState<RunPokemon[]>([]);
  const loadedRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    onPokemonChange?.(pokemon);
  }, [pokemon, onPokemonChange]);

  useEffect(() => {
    const controller = new AbortController();

    void listRunPokemon(runId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          loadedRef.current = true;
          setPokemon(result);
          setLoadError(null);
          setLoading(false);
        }
      })
      .catch((error: unknown) => {
        // Un refresco de fondo que falla no debe tapar lo que ya se ve: el próximo aviso,
        // o la reconexión del canal, lo vuelve a intentar.
        if (!controller.signal.aborted && !loadedRef.current) {
          setLoadError(getPokemonErrorMessage(error));
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [runId, refreshKey]);

  async function reload() {
    setLoading(true);
    setLoadError(null);

    try {
      setPokemon(await listRunPokemon(runId));
    } catch (error) {
      setLoadError(getPokemonErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  function handleCreated(created: RunPokemon) {
    setPokemon((current) => [...current, created]);
    setActionError(null);
  }

  function handleUpdated(updated: RunPokemon) {
    setPokemon((current) => current.map((item) => (item.id === updated.id ? updated : item)));

    setActionError(null);
  }

  async function handleMove(currentPokemon: RunPokemon, input: MovePokemonInput) {
    if (movingId !== null || editingId !== null) {
      return;
    }

    setMovingId(currentPokemon.id);
    setActionError(null);

    try {
      const updated = await moveRunPokemon(runId, currentPokemon.id, input);

      setPokemon((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    } catch (error) {
      setActionError(getPokemonErrorMessage(error));
    } finally {
      setMovingId(null);
    }
  }

  const team = pokemon.filter((item) => item.status === 'TEAM');

  const box = pokemon.filter((item) => item.status === 'BOX');

  const fainted = pokemon.filter((item) => item.status === 'FAINTED');

  const occupiedSlots = team
    .map((item) => item.teamSlot)
    .filter((slot): slot is number => slot !== null);

  const editingPokemon =
    editingId === null ? undefined : pokemon.find((item) => item.id === editingId);

  if (loading) {
    return (
      <section aria-label="Pokémon de la partida" className="min-w-0 space-y-8">
        <p role="status" className="text-sm text-text-secondary">
          Cargando Pokémon...
        </p>
        <div key="run-progress">{afterTeam}</div>
      </section>
    );
  }

  if (loadError) {
    return (
      <section aria-label="Pokémon de la partida" className="min-w-0 space-y-8">
        <div className="space-y-3 rounded-xl border border-danger/30 bg-surface p-5">
          <p role="alert" className="text-sm text-danger">
            {loadError}
          </p>

          <button
            type="button"
            onClick={() => void reload()}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-on-brand"
          >
            Reintentar
          </button>
        </div>
        <div key="run-progress">{afterTeam}</div>
      </section>
    );
  }

  function renderPokemonCard(item: RunPokemon) {
    return (
      <PokemonCard
        key={item.id}
        pokemon={item}
        occupiedSlots={occupiedSlots}
        moving={movingId !== null}
        onMove={(selected, input) => {
          void handleMove(selected, input);
        }}
        onEdit={(selected) => {
          setEditingId(selected.id);
        }}
      />
    );
  }

  return (
    <section aria-label="Pokémon de la partida" className="min-w-0 space-y-8">
      <h2 className="sr-only">Pokémon de la partida</h2>

      {actionError && (
        <p
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
        >
          {actionError}
        </p>
      )}

      <section aria-label="Equipo Pokémon" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-semibold">Equipo</h3>

            <p className="mt-1 text-xs text-text-secondary">Tus Pokémon activos</p>
          </div>

          <span className="rounded-full border border-white/10 bg-surface px-3 py-1 text-sm font-bold text-text-primary">
            {team.length} / 6
          </span>
        </div>

        <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {TEAM_SLOTS.map((slot) => {
            const member = team.find((item) => item.teamSlot === slot);

            return (
              <div key={slot} className="flex min-w-0 flex-col gap-2">
                <p className="px-1 text-xs font-medium text-text-secondary sm:text-xs">
                  Posición {slot}
                </p>

                <div className="flex flex-1 flex-col">
                  {member ? renderPokemonCard(member) : <EmptyTeamSlot slot={slot} />}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <details className="text-sm text-text-secondary">
        <summary className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-accent">
          <Icon name="monitor" className="h-4 w-4" /> Cómo se actualiza el equipo en OBS{' '}
          <Icon name="chevron-down" className="h-4 w-4" />
        </summary>
        <div className="mt-2 max-w-2xl">
          <ObsAutoUpdateNotice />
        </div>
      </details>

      <div key="run-progress">{afterTeam}</div>

      <section aria-label="Caja Pokémon" className="space-y-4 border-t border-white/10 pt-7">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-semibold">Caja</h3>

            <p className="mt-1 text-xs text-text-secondary">Pokémon almacenados</p>
          </div>

          <span className="text-sm text-text-secondary">{box.length} Pokémon</span>
        </div>

        {box.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/10 p-5 text-sm text-text-secondary">
            Todavía no hay Pokémon en la caja.
          </p>
        ) : (
          <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {box.map(renderPokemonCard)}
          </div>
        )}
      </section>

      <section aria-label="Bajas Pokémon" className="space-y-4 border-t border-white/10 pt-7">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-semibold">Bajas</h3>

            <p className="mt-1 text-xs text-text-secondary">Pokémon perdidos durante la aventura</p>
          </div>

          <span className="text-sm text-text-secondary">{fainted.length} Pokémon</span>
        </div>

        {fainted.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/10 p-5 text-sm text-text-secondary">
            No hay bajas registradas.
          </p>
        ) : (
          <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {fainted.map(renderPokemonCard)}
          </div>
        )}
      </section>

      <div id="registrar-pokemon" className="scroll-mt-24 border-t border-border pt-7">
        <CreatePokemonForm runId={runId} occupiedSlots={occupiedSlots} onCreated={handleCreated} />
      </div>

      {editingPokemon && (
        <EditPokemonDialog
          key={editingPokemon.id}
          pokemon={editingPokemon}
          onUpdated={handleUpdated}
          onClose={() => setEditingId(null)}
        />
      )}
    </section>
  );
}

export function RunPokemonPanel({
  runId,
  onPokemonChange,
  refreshKey,
  afterTeam,
}: RunPokemonPanelProps) {
  return (
    <RunPokemonPanelContent
      key={runId}
      runId={runId}
      onPokemonChange={onPokemonChange}
      refreshKey={refreshKey}
      afterTeam={afterTeam}
    />
  );
}

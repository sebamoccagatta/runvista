import { Icon } from '@runvista/ui';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';

import { getPokeBall } from '@runvista/pokemon/pokeballs';

import { CreatePokemonForm } from './CreatePokemonForm';
import { EditPokemonDialog } from './EditPokemonDialog';
import { PokemonSprite } from './PokemonSprite';
import {
  getPokemonErrorMessage,
  listRunPokemon,
  moveRunPokemon,
  type MovePokemonInput,
  type PokemonStatus,
  type RunPokemon,
} from './pokemon.api';
import { describePokemon, getPokemonFormName, getPokemonName } from './pokemon-summary';
import { POKEMON_TABS, type PokemonTab } from './pokemon-tabs';
import { ExistingPokemonNotice, PendingRegistrationNotice } from './RegistrationNotice';
import { RegisterPokemonDialog } from './RegisterPokemonDialog';
import { TeamPublicationStatus } from './TeamPublicationStatus';

import { isWriteOutcomeUnknown } from '../api/runs.api';
import { SaveReviewNotice } from '../components/SaveReviewNotice';
import { useSaveReview } from '../components/use-save-review';
import {
  forgetPendingCreate,
  usePendingCreate,
  useSessionConfirmed,
} from '../recovery/pending-creates';
import { SectionHeader } from '../studio/StudioSection';
import { primaryButton, secondaryButton } from '../types';

const TAB_LABELS: Record<PokemonTab, string> = {
  team: 'Equipo',
  box: 'Caja',
  cemetery: 'Cementerio',
};

const STATUS_TABS: Record<PokemonStatus, PokemonTab> = {
  TEAM: 'team',
  BOX: 'box',
  FAINTED: 'cemetery',
};

interface RunPokemonPanelProps {
  runId: string;
  tab: PokemonTab;
  onTabChange: (tab: PokemonTab) => void;
  /**
   * Sube cuando otra persona cambió los Pokémon de la partida. Cada cambio vuelve a pedir
   * la lista, en silencio: no muestra "Cargando" ni reemplaza lo que ya se ve por un error.
   */
  refreshKey?: number;
}

const TEAM_SLOTS = [1, 2, 3, 4, 5, 6] as const;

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
            <h3
              className="min-w-0 truncate text-sm font-bold text-text-primary sm:text-base"
              title={displayName}
            >
              {displayName}
            </h3>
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
              Cementerio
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

function RunPokemonPanelContent({ runId, tab, onTabChange, refreshKey = 0 }: RunPokemonPanelProps) {
  const [pokemon, setPokemon] = useState<RunPokemon[]>([]);
  const loadedRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);
  const [creating, setCreating] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);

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
      loadedRef.current = true;
    } catch (error) {
      setLoadError(getPokemonErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  /** Vuelve a pedir la lista sin desmontar nada, para revisar un guardado sin confirmar. */
  async function requeryPokemon(): Promise<boolean> {
    setPokemon(await listRunPokemon(runId));

    return true;
  }

  const moveReview = useSaveReview('pokemon', requeryPokemon);

  // Un alta sin confirmar, aunque venga de antes de recargar. Mientras se está enviando no hay nada
  // que revisar: el resultado lo va a decir la respuesta.
  const scope = useMemo(() => ({ kind: 'pokemon' as const, runId }), [runId]);
  const pendingId = usePendingCreate(scope);
  const sessionConfirmed = useSessionConfirmed();
  // El alta que se ofrecía al abrir el registro: solo esa se retoma. `null` si es una nueva.
  const [resumedId, setResumedId] = useState<string | null>(null);
  const [existing, setExisting] = useState<RunPokemon | null>(null);
  const confirmed = creating ? undefined : pokemon.find((item) => item.id === pendingId);

  if (confirmed && existing?.id !== confirmed.id) {
    setExisting(confirmed);
  }

  const confirmedId = confirmed?.id;

  useEffect(() => {
    if (confirmedId) {
      forgetPendingCreate(confirmedId);
    }
  }, [confirmedId]);

  /** Cómo está ahora: pudo cambiar mientras el aviso sigue a la vista. */
  const currentExisting = existing && (pokemon.find((item) => item.id === existing.id) ?? existing);

  function openRegistration() {
    setResumedId(pendingId);
    setRegistering(true);
  }

  function handleCreated(created: RunPokemon) {
    // Cambiar de pestaña traería de vuelta a quien ya se fue a otra sección.
    if (!moveReview.isMounted()) {
      return;
    }

    // Un aviso en vivo pudo traerlo antes que la respuesta.
    setPokemon((current) => [...current.filter((item) => item.id !== created.id), created]);
    setActionError(null);
    setExisting(null);
    setRegistering(false);
    onTabChange(STATUS_TABS[created.status]);
  }

  /** La API lo devolvió como está ahora, sin modificarlo. */
  function handleExisting(found: RunPokemon) {
    setPokemon((current) => [...current.filter((item) => item.id !== found.id), found]);
    setExisting(found);
  }

  function handleUpdated(updated: RunPokemon) {
    setPokemon((current) => current.map((item) => (item.id === updated.id ? updated : item)));

    setActionError(null);
  }

  async function handleMove(currentPokemon: RunPokemon, input: MovePokemonInput) {
    if (movingId !== null || editingId !== null || moveReview.blocked) {
      return;
    }

    setMovingId(currentPokemon.id);
    setActionError(null);
    moveReview.clear();

    try {
      const updated = await moveReview.track(moveRunPokemon(runId, currentPokemon.id, input));

      setPokemon((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    } catch (error) {
      if (isWriteOutcomeUnknown(error)) {
        await moveReview.check();
      } else {
        setActionError(getPokemonErrorMessage(error));
      }
    } finally {
      setMovingId(null);
    }
  }

  const lists: Record<PokemonTab, RunPokemon[]> = {
    team: pokemon.filter((item) => item.status === 'TEAM'),
    box: pokemon.filter((item) => item.status === 'BOX'),
    cemetery: pokemon.filter((item) => item.status === 'FAINTED'),
  };

  const occupiedSlots = lists.team
    .map((item) => item.teamSlot)
    .filter((slot): slot is number => slot !== null);

  const editingPokemon =
    editingId === null ? undefined : pokemon.find((item) => item.id === editingId);

  function handleTabKey(event: KeyboardEvent) {
    const index = POKEMON_TABS.indexOf(tab);
    const next = {
      ArrowRight: (index + 1) % POKEMON_TABS.length,
      ArrowLeft: (index - 1 + POKEMON_TABS.length) % POKEMON_TABS.length,
      Home: 0,
      End: POKEMON_TABS.length - 1,
    }[event.key];

    if (next !== undefined) {
      event.preventDefault();
      onTabChange(POKEMON_TABS[next]!);
      tabsRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
    }
  }

  function renderPokemonCard(item: RunPokemon) {
    return (
      <PokemonCard
        key={item.id}
        pokemon={item}
        occupiedSlots={occupiedSlots}
        moving={movingId !== null || moveReview.blocked}
        onMove={(selected, input) => {
          void handleMove(selected, input);
        }}
        onEdit={(selected) => {
          setEditingId(selected.id);
        }}
      />
    );
  }

  const ready = !loading && !loadError;

  return (
    <>
      <SectionHeader
        title="Pokémon"
        description="Tu equipo, tu caja y los que quedaron en el camino."
        action={
          ready && (
            <button
              type="button"
              className={primaryButton}
              disabled={moveReview.blocked || !sessionConfirmed}
              onClick={openRegistration}
            >
              <Icon name="plus" className="size-4" /> Registrar Pokémon
            </button>
          )
        }
      />

      {loading && (
        <p role="status" className="text-sm text-text-secondary">
          Cargando Pokémon...
        </p>
      )}

      {loadError && (
        <div className="space-y-3 rounded-card border border-danger/30 bg-surface p-5">
          <p role="alert" className="text-sm text-danger">
            {loadError}
          </p>

          <button type="button" onClick={() => void reload()} className={primaryButton}>
            Reintentar
          </button>
        </div>
      )}

      {ready && (
        <>
          <div
            ref={tabsRef}
            role="tablist"
            aria-label="Pokémon de la partida"
            onKeyDown={handleTabKey}
            className="flex gap-6 border-b border-border"
          >
            {POKEMON_TABS.map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                id={`pokemon-tab-${item}`}
                aria-selected={item === tab}
                aria-controls="pokemon-tab-panel"
                tabIndex={item === tab ? 0 : -1}
                onClick={() => onTabChange(item)}
                className={`-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 text-sm font-semibold transition-colors ${
                  item === tab
                    ? 'border-accent text-accent'
                    : 'border-transparent text-text-secondary hover:text-text-primary'
                }`}
              >
                {TAB_LABELS[item]}{' '}
                <span className="rounded bg-surface-raised px-1.5 text-xs text-text-secondary tabular-nums">
                  {item === 'team' ? `${lists.team.length} / 6` : lists[item].length}
                </span>
              </button>
            ))}
          </div>

          {actionError && (
            <p
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {actionError}
            </p>
          )}

          <SaveReviewNotice
            // Con la lista ya consultada, el aviso del alta es más preciso que el general.
            review={
              moveReview.review === 'checked' && (pendingId !== null || currentExisting)
                ? null
                : moveReview.review
            }
            onCheck={() => void moveReview.check()}
          >
            Ya actualizamos la lista. Revisá cómo quedó el Pokémon antes de repetir el cambio.
          </SaveReviewNotice>

          {/* Con el registro abierto, lo dice el formulario. */}
          {!registering && currentExisting && (
            <ExistingPokemonNotice
              summary={describePokemon(currentExisting)}
              differs={false}
              onEdit={() => {}}
              onRegisterAnother={() => {}}
              onAcknowledge={() => setExisting(null)}
            />
          )}

          {!registering && !currentExisting && pendingId !== null && !moveReview.blocked && (
            <PendingRegistrationNotice
              detail="Puede que no se haya guardado, pero no podemos asegurarlo. Si lo volvés a cargar, sigue siendo el mismo registro y no se duplica. Al recargar la página no se conserva lo que escribiste."
              onCheck={() => void moveReview.check()}
              onDiscard={() => forgetPendingCreate(pendingId)}
            >
              <button type="button" className={secondaryButton} onClick={openRegistration}>
                Volver a cargarlo
              </button>
            </PendingRegistrationNotice>
          )}

          <div
            id="pokemon-tab-panel"
            role="tabpanel"
            aria-labelledby={`pokemon-tab-${tab}`}
            className="space-y-5"
          >
            {/* Montado en todas las pestañas: cambiar de una a otra no repite la consulta ni
                habilita otra publicación mientras hay una en curso. */}
            {tab === 'team' && (
              <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-3 xl:grid-cols-6">
                {TEAM_SLOTS.map((slot) => {
                  const member = lists.team.find((item) => item.teamSlot === slot);

                  return (
                    <div key={slot} className="flex min-w-0 flex-col gap-1.5">
                      <p className="px-1 text-xs font-medium text-text-secondary">
                        Posición {slot}
                      </p>

                      <div className="flex flex-1 flex-col">
                        {member ? renderPokemonCard(member) : <EmptyTeamSlot slot={slot} />}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div hidden={tab !== 'team'}>
              <TeamPublicationStatus
                runId={runId}
                teamVersion={lists.team.map((item) => `${item.id}:${item.updatedAt}`).join()}
              />
            </div>
            {tab !== 'team' &&
              (lists[tab].length === 0 ? (
                <p className="rounded-card border border-dashed border-border p-8 text-center text-sm text-text-secondary">
                  {tab === 'box'
                    ? 'Todavía no hay Pokémon en la caja.'
                    : 'No hay Pokémon en el cementerio.'}
                </p>
              ) : (
                <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]">
                  {lists[tab].map(renderPokemonCard)}
                </div>
              ))}
          </div>

          <RegisterPokemonDialog
            open={registering}
            locked={creating}
            onClose={() => setRegistering(false)}
          >
            <CreatePokemonForm
              runId={runId}
              occupiedSlots={occupiedSlots}
              open={registering}
              resumedId={resumedId}
              onCreated={handleCreated}
              existing={currentExisting}
              onExisting={handleExisting}
              onExistingResolved={() => setExisting(null)}
              onEditExisting={() => {
                setRegistering(false);
                setEditingId(currentExisting?.id ?? null);
                setExisting(null);
              }}
              onRequery={requeryPokemon}
              onSavingChange={setCreating}
              onShowList={() => setRegistering(false)}
            />
          </RegisterPokemonDialog>

          {editingPokemon && (
            <EditPokemonDialog
              key={editingPokemon.id}
              pokemon={editingPokemon}
              onUpdated={handleUpdated}
              onRequery={requeryPokemon}
              onClose={(unresolved) => {
                setEditingId(null);

                // Descartar el formulario no levanta el bloqueo: antes hay que ver qué se guardó.
                if (unresolved) {
                  void moveReview.check();
                }
              }}
            />
          )}
        </>
      )}
    </>
  );
}

export function RunPokemonPanel(props: RunPokemonPanelProps) {
  return <RunPokemonPanelContent key={props.runId} {...props} />;
}

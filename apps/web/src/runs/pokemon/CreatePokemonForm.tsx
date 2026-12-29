import { ModalBody, ModalFooter } from '@runvista/ui';
import { useLayoutEffect, useMemo, useState, type FormEvent } from 'react';

import { isPokemonVarietyForSpecies } from '@runvista/pokemon/varieties';

import {
  createRunPokemon,
  getPokemonErrorMessage,
  type CreatePokemonInput,
  type PokemonStatus,
  type RunPokemon,
} from './pokemon.api';
import { isWriteOutcomeUnknown } from '../api/runs.api';
import { SaveReviewNotice } from '../components/SaveReviewNotice';
import { useSaveReview } from '../components/use-save-review';
import { forgetPendingCreate, usePendingCreate } from '../recovery/pending-creates';
import { sendCreate } from '../recovery/send-create';
import { primaryButton, secondaryButton } from '../types';
import { PokemonSpeciesSelect } from './PokemonSpeciesSelect';
import { HeldItemSelect } from './HeldItemSelect';
import { PokeBallSelect } from './PokeBallSelect';
import { PokemonVarietySelect } from './PokemonVarietySelect';
import { describePokemon } from './pokemon-summary';
import { ExistingPokemonNotice, PendingRegistrationNotice } from './RegistrationNotice';

interface CreatePokemonFormProps {
  runId: string;
  onCreated: (pokemon: RunPokemon) => void;
  /** El alta anterior, si resultó que ya existía. Mientras esté, no se envía otra. */
  existing?: RunPokemon | null;
  onExisting?: (pokemon: RunPokemon) => void;
  onExistingResolved?: () => void;
  onEditExisting?: () => void;
  /** El alta sin confirmar que se retoma al abrirlo. Sin ella, es una nueva. */
  resumedId?: string | null;
  /** Con el diálogo cerrado, los avisos los muestra la sección. */
  open?: boolean;
  occupiedSlots?: readonly number[];
  /** Vuelve a pedir los Pokémon de la partida. Sin ella no se puede repetir un alta sin confirmar. */
  onRequery?: () => Promise<boolean>;
  /** Avisa mientras hay un alta en curso, para no cerrar el diálogo. */
  onSavingChange?: (saving: boolean) => void;
  /** Deja ver la lista sin perder lo escrito. */
  onShowList?: () => void;
}

const STATUS_OPTIONS: {
  value: PokemonStatus;
  label: string;
}[] = [
  { value: 'TEAM', label: 'Equipo' },
  { value: 'BOX', label: 'Caja' },
  { value: 'FAINTED', label: 'Cementerio' },
];

/** Si el Pokémon está como se lo escribió. Lo que no se envió equivale a vacío. */
function matches(pokemon: RunPokemon, draft: Omit<CreatePokemonInput, 'id'>): boolean {
  return (
    pokemon.speciesId === draft.speciesId &&
    (pokemon.pokemonId ?? null) === (draft.pokemonId ?? null) &&
    pokemon.nickname === draft.nickname &&
    pokemon.level === draft.level &&
    pokemon.isShiny === draft.isShiny &&
    (pokemon.pokeBall ?? null) === draft.pokeBall &&
    (pokemon.heldItem ?? null) === draft.heldItem &&
    pokemon.status === draft.status &&
    pokemon.teamSlot === (draft.teamSlot ?? null)
  );
}

const TEAM_SLOTS = [1, 2, 3, 4, 5, 6] as const;

export function CreatePokemonForm({
  runId,
  onCreated,
  existing = null,
  onExisting = () => {},
  onExistingResolved = () => {},
  onEditExisting = () => {},
  resumedId = null,
  open = true,
  occupiedSlots = [],
  onRequery = async () => false,
  onSavingChange,
  onShowList,
}: CreatePokemonFormProps) {
  const [speciesId, setSpeciesId] = useState<number | null>(null);
  const [pokemonId, setPokemonId] = useState<number | null>(null);
  const [nickname, setNickname] = useState('');
  const [level, setLevel] = useState('');
  const [isShiny, setIsShiny] = useState(false);
  const [pokeBall, setPokeBall] = useState<string | null>(null);
  const [heldItem, setHeldItem] = useState<string | null>(null);
  const [status, setStatus] = useState<PokemonStatus>('BOX');
  const [teamSlot, setTeamSlot] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { review, check, clear, track, isMounted, blocked } = useSaveReview('pokemon', onRequery, {
    resume: false,
  });

  const scope = useMemo(() => ({ kind: 'pokemon' as const, runId }), [runId]);
  const pendingId = usePendingCreate(scope);
  const [sentId, setSentId] = useState<string | null>(null);
  // Se repite el id que se está retomando o el que ya envió este formulario. Uno que apareció
  // después es de otra intención.
  const retryId = pendingId === resumedId || pendingId === sentId ? pendingId : null;

  // Antes de pintar: el diálogo no puede cerrarse ni un instante después de empezar a guardar.
  useLayoutEffect(() => {
    onSavingChange?.(saving);
  }, [onSavingChange, saving]);

  const parsedLevel = level.trim() === '' ? null : Number(level);

  const validLevel =
    parsedLevel === null ||
    (Number.isInteger(parsedLevel) && parsedLevel >= 1 && parsedLevel <= 100);

  const validNickname = nickname.trim().length <= 50;

  const validSlot = status !== 'TEAM' || (teamSlot !== null && !occupiedSlots.includes(teamSlot));

  const validVariety =
    pokemonId === null || (speciesId !== null && isPokemonVarietyForSpecies(speciesId, pokemonId));

  const canSubmit =
    speciesId !== null &&
    validLevel &&
    validNickname &&
    validSlot &&
    validVariety &&
    !saving &&
    !blocked &&
    !existing;

  const draft = {
    speciesId: speciesId ?? 0,
    ...(pokemonId !== null ? { pokemonId } : {}),
    nickname: nickname.trim() || null,
    level: parsedLevel,
    isShiny,
    pokeBall,
    heldItem,
    status,
    ...(status === 'TEAM' ? { teamSlot } : {}),
  };

  function resetForm() {
    setSpeciesId(null);
    setPokemonId(null);
    setNickname('');
    setLevel('');
    setIsShiny(false);
    setPokeBall(null);
    setHeldItem(null);
    setStatus('BOX');
    setTeamSlot(null);
    setError(null);
    clear();
  }

  function changeSpecies(nextSpeciesId: number | null) {
    setSpeciesId(nextSpeciesId);
    setPokemonId(null);
    setError(null);
  }

  function changeStatus(nextStatus: PokemonStatus) {
    setStatus(nextStatus);
    setTeamSlot(null);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSubmit) {
      return;
    }

    setSaving(true);
    setError(null);
    clear();

    try {
      const { created, pokemon } = await track(
        sendCreate(
          scope,
          retryId,
          (id) => {
            setSentId(id);

            return createRunPokemon(runId, { id, ...draft });
          },
          isMounted,
        ),
      );

      // Lo escrito se conserva: puede no coincidir con el que ya existía.
      if (!created) {
        onExisting(pokemon);
        return;
      }

      resetForm();
      onCreated(pokemon);
    } catch (cause) {
      if (isWriteOutcomeUnknown(cause)) {
        await check();
      } else {
        setError(getPokemonErrorMessage(cause));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="contents">
      <ModalBody className="space-y-5 py-5">
        <fieldset disabled={saving} className="space-y-5">
          <PokemonSpeciesSelect value={speciesId} onChange={changeSpecies} disabled={saving} />

          <PokemonVarietySelect
            speciesId={speciesId}
            value={pokemonId}
            onChange={(nextPokemonId) => {
              setPokemonId(nextPokemonId);
              setError(null);
            }}
            disabled={saving}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <label htmlFor="pokemon-nickname" className="block text-sm font-semibold">
                Apodo
              </label>

              <input
                id="pokemon-nickname"
                value={nickname}
                onChange={(event) => setNickname(event.target.value)}
                maxLength={50}
                placeholder="Opcional"
                className="min-h-12 w-full rounded-xl border border-white/10 bg-surface-raised px-3 text-sm text-text-primary outline-none focus:border-accent"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="pokemon-level" className="block text-sm font-semibold">
                Nivel
              </label>

              <input
                id="pokemon-level"
                type="number"
                min={1}
                max={100}
                step={1}
                value={level}
                onChange={(event) => setLevel(event.target.value)}
                aria-invalid={!validLevel}
                placeholder="Opcional"
                className="min-h-12 w-full rounded-xl border border-white/10 bg-surface-raised px-3 text-sm text-text-primary outline-none focus:border-accent"
              />

              {!validLevel && (
                <p role="alert" className="text-xs text-brand">
                  El nivel debe estar entre 1 y 100.
                </p>
              )}
            </div>
          </div>

          <PokeBallSelect
            id="pokemon-poke-ball"
            value={pokeBall}
            onChange={setPokeBall}
            disabled={saving}
          />

          <HeldItemSelect
            id="pokemon-held-item"
            value={heldItem}
            onChange={setHeldItem}
            disabled={saving}
          />

          <label className="flex items-center gap-3 rounded-xl border border-white/10 bg-surface-raised px-4 py-3">
            <input
              type="checkbox"
              checked={isShiny}
              onChange={(event) => setIsShiny(event.target.checked)}
              className="h-4 w-4 accent-accent"
            />

            <span className="text-sm font-semibold">Pokémon shiny</span>

            <span aria-hidden="true" className="ml-auto">
              ✨
            </span>
          </label>

          <div className="space-y-2">
            <label htmlFor="pokemon-status" className="block text-sm font-semibold">
              Destino inicial
            </label>

            <select
              id="pokemon-status"
              value={status}
              onChange={(event) => changeStatus(event.target.value as PokemonStatus)}
              className="min-h-12 w-full rounded-xl border border-white/10 bg-surface-raised px-3 text-sm text-text-primary outline-none focus:border-accent"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          {status === 'TEAM' && (
            <div className="space-y-3">
              <p className="text-sm font-semibold">Posición del equipo</p>

              <div
                role="group"
                aria-label="Posición del equipo"
                className="grid grid-cols-3 gap-2 sm:grid-cols-6"
              >
                {TEAM_SLOTS.map((slot) => {
                  const occupied = occupiedSlots.includes(slot);
                  const selected = teamSlot === slot;

                  return (
                    <button
                      key={slot}
                      type="button"
                      disabled={occupied}
                      aria-pressed={selected}
                      aria-label={`Posición ${slot}${occupied ? ', ocupada' : ''}`}
                      onClick={() => {
                        setTeamSlot(slot);
                        setError(null);
                      }}
                      className={`min-h-12 rounded-xl border text-sm font-bold transition-colors ${
                        selected
                          ? 'border-accent bg-accent/15 text-accent'
                          : occupied
                            ? 'border-white/5 bg-white/5 text-text-secondary/40'
                            : 'border-white/10 bg-surface-raised text-text-primary hover:border-accent/50'
                      }`}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-text-secondary">
                Las posiciones ocupadas no se pueden seleccionar.
              </p>
            </div>
          )}
        </fieldset>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
          >
            {error}
          </p>
        )}

        {/* Con la lista ya consultada decide el id, en los avisos que siguen. */}
        <SaveReviewNotice
          review={review === 'checked' ? null : review}
          onCheck={() => void check()}
        >
          {null}
        </SaveReviewNotice>

        {open && existing && !saving && (
          <ExistingPokemonNotice
            summary={describePokemon(existing)}
            differs={speciesId !== null && !matches(existing, draft)}
            onEdit={onEditExisting}
            onRegisterAnother={onExistingResolved}
            onAcknowledge={() => {
              resetForm();
              onCreated(existing);
            }}
          />
        )}

        {open && retryId !== null && !existing && !saving && !blocked && (
          <PendingRegistrationNotice
            detail="Puede que no se haya guardado, pero no podemos asegurarlo. Si lo enviás desde acá, sigue siendo el mismo registro y no se duplica."
            onCheck={() => void check()}
            onDiscard={() => forgetPendingCreate(retryId)}
          >
            {onShowList && (
              <button type="button" className={secondaryButton} onClick={onShowList}>
                Ver la lista
              </button>
            )}
          </PendingRegistrationNotice>
        )}
      </ModalBody>

      <ModalFooter divided>
        <button
          type="button"
          disabled={saving || blocked}
          onClick={resetForm}
          className={secondaryButton}
        >
          Limpiar
        </button>

        <button type="submit" disabled={!canSubmit} className={primaryButton}>
          {saving ? 'Guardando...' : 'Registrar Pokémon'}
        </button>
      </ModalFooter>
    </form>
  );
}

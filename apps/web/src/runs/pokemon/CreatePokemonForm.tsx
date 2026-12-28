import { ModalBody, ModalFooter } from '@runvista/ui';
import { useLayoutEffect, useState, type FormEvent } from 'react';

import { isPokemonVarietyForSpecies } from '@runvista/pokemon/varieties';

import {
  createRunPokemon,
  getPokemonErrorMessage,
  type PokemonStatus,
  type RunPokemon,
} from './pokemon.api';
import { isWriteOutcomeUnknown } from '../api/runs.api';
import { SaveReviewNotice } from '../components/SaveReviewNotice';
import { useSaveReview } from '../components/use-save-review';
import { primaryButton, secondaryButton } from '../types';
import { PokemonSpeciesSelect } from './PokemonSpeciesSelect';
import { HeldItemSelect } from './HeldItemSelect';
import { PokeBallSelect } from './PokeBallSelect';
import { PokemonVarietySelect } from './PokemonVarietySelect';

interface CreatePokemonFormProps {
  runId: string;
  onCreated: (pokemon: RunPokemon) => void;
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

const TEAM_SLOTS = [1, 2, 3, 4, 5, 6] as const;

export function CreatePokemonForm({
  runId,
  onCreated,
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
  const { review, check, clear, track, blocked } = useSaveReview('pokemon', onRequery, {
    resume: false,
  });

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
    !blocked;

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

    if (!canSubmit || speciesId === null || saving) {
      return;
    }

    setSaving(true);
    setError(null);
    clear();

    try {
      const pokemon = await track(
        createRunPokemon(runId, {
          speciesId,
          ...(pokemonId !== null ? { pokemonId } : {}),
          nickname: nickname.trim() || null,
          level: parsedLevel,
          isShiny,
          pokeBall,
          heldItem,
          status,
          ...(status === 'TEAM' ? { teamSlot } : {}),
        }),
      );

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

        <SaveReviewNotice review={review} onCheck={() => void check()}>
          <p>
            Ya actualizamos la lista. Buscalo en el equipo, la caja y el cementerio: si lo registrás
            otra vez, puede quedar duplicado. Conservamos lo que escribiste.
          </p>
          {onShowList && (
            <button type="button" className={`${secondaryButton} mt-3`} onClick={onShowList}>
              Ver la lista
            </button>
          )}
        </SaveReviewNotice>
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

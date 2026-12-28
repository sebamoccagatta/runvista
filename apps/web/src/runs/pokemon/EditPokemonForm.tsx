import { ModalBody, ModalFooter } from '@runvista/ui';
import { useLayoutEffect, useState, type FormEvent, type ReactNode } from 'react';

import { HeldItemSelect } from './HeldItemSelect';
import { PokeBallSelect } from './PokeBallSelect';

import { getPokemonSpecies } from '@runvista/pokemon/species';
import { isPokemonVarietyForSpecies } from '@runvista/pokemon/varieties';

import {
  getPokemonErrorMessage,
  updateRunPokemon,
  type RunPokemon,
  type UpdatePokemonInput,
} from './pokemon.api';
import { isWriteOutcomeUnknown } from '../api/runs.api';
import { SaveReviewNotice } from '../components/SaveReviewNotice';
import { useSaveReview } from '../components/use-save-review';
import { primaryButton, secondaryButton } from '../types';
import { PokemonSpeciesSelect } from './PokemonSpeciesSelect';
import { PokemonVarietySelect } from './PokemonVarietySelect';

export interface EditPokemonStatus {
  saving: boolean;
  unresolved: boolean;
}

/** Cuerpo y acciones del diálogo de edición. */
interface EditPokemonFormProps {
  pokemon: RunPokemon;
  onUpdated: (pokemon: RunPokemon) => void;
  onCancel: () => void;
  /** Lo que se muestra antes de los campos. */
  summary?: ReactNode;
  /** `unresolved`: el último guardado sigue sin poder comprobarse. */
  onStatusChange?: (status: EditPokemonStatus) => void;
  /** Vuelve a pedir los Pokémon; al terminar, `pokemon` trae lo guardado. */
  onRequery?: () => Promise<boolean>;
}

export function EditPokemonForm({
  pokemon,
  onUpdated,
  onCancel,
  summary,
  onStatusChange,
  onRequery = async () => false,
}: EditPokemonFormProps) {
  const [nickname, setNickname] = useState(pokemon.nickname ?? '');

  const [level, setLevel] = useState(pokemon.level?.toString() ?? '');

  const [isShiny, setIsShiny] = useState(pokemon.isShiny);

  const [pokeBall, setPokeBall] = useState<string | null>(pokemon.pokeBall ?? null);
  const [heldItem, setHeldItem] = useState<string | null>(pokemon.heldItem ?? null);

  const [pokemonId, setPokemonId] = useState<number | null>(pokemon.pokemonId ?? null);

  // `null` mientras la persona escribe en el buscador y todavía no eligió una especie.
  const [nextSpeciesId, setNextSpeciesId] = useState<number | null>(pokemon.speciesId);

  const [saving, setSaving] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const { review, check, clear, track, blocked } = useSaveReview('pokemon', onRequery, {
    resume: false,
  });

  // Antes de pintar: el diálogo no puede cerrarse ni un instante después de empezar a guardar.
  useLayoutEffect(() => {
    onStatusChange?.({ saving, unresolved: blocked });
  }, [onStatusChange, saving, blocked]);

  const species = getPokemonSpecies(pokemon.speciesId);

  const speciesChanged = nextSpeciesId !== null && nextSpeciesId !== pokemon.speciesId;

  // Las formas dependen de la especie: se usa la elegida, no la guardada.
  const currentSpeciesId = nextSpeciesId ?? pokemon.speciesId;

  const speciesName = species?.displayName ?? `Pokémon #${pokemon.speciesId}`;

  const parsedNickname = nickname.trim() || null;

  const parsedLevel = level.trim() === '' ? null : Number(level);

  const validNickname = nickname.trim().length <= 50;

  const validLevel =
    parsedLevel === null ||
    (Number.isInteger(parsedLevel) && parsedLevel >= 1 && parsedLevel <= 100);

  const validSpecies = nextSpeciesId !== null;

  const validVariety =
    pokemonId === null || isPokemonVarietyForSpecies(currentSpeciesId, pokemonId);

  const nicknameChanged = parsedNickname !== pokemon.nickname;

  const levelChanged = parsedLevel !== pokemon.level;

  const shinyChanged = isShiny !== pokemon.isShiny;

  const pokeBallChanged = pokeBall !== (pokemon.pokeBall ?? null);

  const heldItemChanged = heldItem !== (pokemon.heldItem ?? null);

  const varietyChanged = pokemonId !== (pokemon.pokemonId ?? null);

  const hasChanges =
    speciesChanged ||
    nicknameChanged ||
    levelChanged ||
    shinyChanged ||
    varietyChanged ||
    pokeBallChanged ||
    heldItemChanged;

  const canSubmit =
    validSpecies &&
    validNickname &&
    validLevel &&
    validVariety &&
    hasChanges &&
    !saving &&
    !blocked;

  function handleSpeciesChange(speciesId: number | null) {
    setNextSpeciesId(speciesId);

    // La forma anterior no pertenece a la nueva especie.
    setPokemonId(speciesId === pokemon.speciesId ? (pokemon.pokemonId ?? null) : null);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSubmit) {
      return;
    }

    const changes: UpdatePokemonInput = {
      ...(speciesChanged && nextSpeciesId !== null ? { speciesId: nextSpeciesId } : {}),
      ...(nicknameChanged ? { nickname: parsedNickname } : {}),
      ...(levelChanged ? { level: parsedLevel } : {}),
      ...(shinyChanged ? { isShiny } : {}),
      ...(pokeBallChanged ? { pokeBall } : {}),
      ...(heldItemChanged ? { heldItem } : {}),
      ...(varietyChanged ? { pokemonId } : {}),
    };

    setSaving(true);
    setError(null);
    clear();

    try {
      const updated = await track(updateRunPokemon(pokemon.runId, pokemon.id, changes));

      onUpdated(updated);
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
    <form
      aria-label={`Editar ${pokemon.nickname || speciesName}`}
      onSubmit={(event) => void handleSubmit(event)}
      className="contents"
    >
      <ModalBody className="space-y-4 py-5">
        {summary}

        <fieldset disabled={saving} className="space-y-4">
          <div className="space-y-1">
            <PokemonSpeciesSelect value={nextSpeciesId} onChange={handleSpeciesChange} />

            <p className="text-xs text-text-secondary">
              ¿Evolucionó? Elegí la nueva especie: se conservan el apodo, el nivel, la Poké Ball y
              su lugar en el equipo o la caja.
            </p>
          </div>

          <PokemonVarietySelect
            speciesId={currentSpeciesId}
            value={pokemonId}
            onChange={(nextPokemonId) => {
              setPokemonId(nextPokemonId);
              setError(null);
            }}
            disabled={saving}
          />

          <div className="space-y-2">
            <label htmlFor={`edit-nickname-${pokemon.id}`} className="block text-xs font-semibold">
              Apodo
            </label>

            <input
              id={`edit-nickname-${pokemon.id}`}
              type="text"
              value={nickname}
              maxLength={50}
              onChange={(event) => setNickname(event.target.value)}
              placeholder="Sin apodo"
              className="min-h-11 w-full rounded-lg border border-white/10 bg-surface-raised px-3 text-sm text-text-primary outline-none focus:border-accent"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor={`edit-level-${pokemon.id}`} className="block text-xs font-semibold">
              Nivel
            </label>

            <input
              id={`edit-level-${pokemon.id}`}
              type="number"
              min={1}
              max={100}
              step={1}
              value={level}
              onChange={(event) => setLevel(event.target.value)}
              aria-invalid={!validLevel}
              placeholder="Sin nivel"
              className="min-h-11 w-full rounded-lg border border-white/10 bg-surface-raised px-3 text-sm text-text-primary outline-none focus:border-accent"
            />

            {!validLevel && (
              <p role="alert" className="text-xs text-brand">
                El nivel debe estar entre 1 y 100.
              </p>
            )}
          </div>

          <PokeBallSelect
            id={`edit-poke-ball-${pokemon.id}`}
            value={pokeBall}
            onChange={setPokeBall}
            disabled={saving}
          />

          <HeldItemSelect
            id={`edit-held-item-${pokemon.id}`}
            value={heldItem}
            onChange={setHeldItem}
            disabled={saving}
          />

          <label className="flex items-center gap-3 rounded-lg border border-white/10 bg-surface-raised px-3 py-3">
            <input
              type="checkbox"
              checked={isShiny}
              onChange={(event) => setIsShiny(event.target.checked)}
              className="h-4 w-4 accent-accent"
            />

            <span className="text-xs font-semibold">Pokémon shiny</span>

            <span aria-hidden="true" className="ml-auto">
              ✨
            </span>
          </label>
        </fieldset>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
          >
            {error}
          </p>
        )}

        <SaveReviewNotice review={review} onCheck={() => void check()}>
          {hasChanges
            ? 'El Pokémon todavía no muestra todos los cambios. Conservamos lo que escribiste: si querés, podés guardarlo otra vez.'
            : 'El Pokémon ya muestra esos datos: no hace falta guardarlos otra vez.'}
        </SaveReviewNotice>
      </ModalBody>

      <ModalFooter divided>
        <button type="button" disabled={saving} onClick={onCancel} className={secondaryButton}>
          Cancelar
        </button>

        <button type="submit" disabled={!canSubmit} className={primaryButton}>
          {saving ? 'Guardando...' : 'Guardar cambios'}
        </button>
      </ModalFooter>
    </form>
  );
}

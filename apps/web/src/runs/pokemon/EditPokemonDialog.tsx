import { ModalDialog, ModalHeader } from '@runvista/ui';
import { useId, useState } from 'react';

import { getPokemonSpecies } from '@runvista/pokemon/species';
import { getPokemonVariety } from '@runvista/pokemon/varieties';

import { EditPokemonForm, type EditPokemonStatus } from './EditPokemonForm';
import { PokemonSprite } from './PokemonSprite';
import type { RunPokemon } from './pokemon.api';

interface EditPokemonDialogProps {
  pokemon: RunPokemon;
  onUpdated: (pokemon: RunPokemon) => void;
  /** Vuelve a pedir los Pokémon, para revisar un guardado sin confirmar. */
  onRequery?: () => Promise<boolean>;
  /** `unresolved`: se cerró sin poder comprobar el último guardado. */
  onClose: (unresolved: boolean) => void;
}

export function EditPokemonDialog({
  pokemon,
  onUpdated,
  onRequery,
  onClose,
}: EditPokemonDialogProps) {
  const [status, setStatus] = useState<EditPokemonStatus>({ saving: false, unresolved: false });
  const titleId = useId();

  const species = getPokemonSpecies(pokemon.speciesId);

  const variety = pokemon.pokemonId != null ? getPokemonVariety(pokemon.pokemonId) : undefined;

  const formName = variety?.displayName ?? species?.displayName ?? `Pokémon #${pokemon.speciesId}`;

  function handleUpdated(updated: RunPokemon) {
    onUpdated(updated);
    onClose(false);
  }

  function close() {
    onClose(status.unresolved);
  }

  return (
    <ModalDialog titleId={titleId} locked={status.saving} onClose={close}>
      <ModalHeader
        divided
        onClose={close}
        closeLabel="Cerrar edición"
        closeDisabled={status.saving}
      >
        <h2 id={titleId} className="font-display text-xl font-semibold">
          Editar Pokémon
        </h2>

        <p className="mt-1 text-sm text-text-secondary">Modificá los datos de este Pokémon.</p>
      </ModalHeader>

      <EditPokemonForm
        key={pokemon.id}
        pokemon={pokemon}
        onUpdated={handleUpdated}
        onCancel={close}
        onRequery={onRequery}
        onStatusChange={setStatus}
        summary={
          <div className="flex items-center gap-4 rounded-xl border border-white/10 bg-surface-raised p-3">
            <PokemonSprite
              speciesId={pokemon.speciesId}
              pokemonId={pokemon.pokemonId ?? null}
              isShiny={pokemon.isShiny}
              size="sm"
              loading="eager"
            />

            <div className="min-w-0 flex-1 space-y-1">
              <p className="truncate font-bold">{pokemon.nickname || formName}</p>

              <p className="text-sm text-text-secondary">
                {formName} · #{String(pokemon.speciesId).padStart(4, '0')}
              </p>

              {pokemon.level !== null && (
                <p className="text-xs text-text-secondary">Nv. {pokemon.level}</p>
              )}
            </div>

            {pokemon.isShiny && (
              <span aria-label="Shiny" className="self-start text-accent">
                ✨
              </span>
            )}
          </div>
        }
      />
    </ModalDialog>
  );
}

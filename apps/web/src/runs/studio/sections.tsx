import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import { RunBadgesPanel } from '../badges/RunBadgesPanel';
import { getHighestTeamLevel } from '../badges/team-level';
import { CollaboratorsPanel } from '../collaborators/CollaboratorsPanel';
import { RunConfigurationPanel } from '../configuration/RunConfigurationPanel';
import { listRunPokemon } from '../pokemon/pokemon.api';
import { readPokemonTab, type PokemonTab } from '../pokemon/pokemon-tabs';
import { RunPokemonPanel } from '../pokemon/RunPokemonPanel';
import { secondaryButton } from '../types';
import { useStudio } from './studio-context';
import { studioPath } from './studio-navigation';
import { SectionHeader, StudioMain } from './StudioSection';

export function PokemonSection() {
  const { run, live } = useStudio();
  const [params, setParams] = useSearchParams();
  const tab = readPokemonTab(params.get('tab'));

  // La pestaña vive en la URL: se puede recargar, compartir y volver atrás.
  function changeTab(next: PokemonTab) {
    if (next !== tab) {
      setParams(next === 'team' ? {} : { tab: next });
    }
  }

  return (
    <StudioMain>
      <RunPokemonPanel runId={run.id} tab={tab} onTabChange={changeTab} refreshKey={live.pokemon} />
    </StudioMain>
  );
}

export function ProgressSection() {
  const { run, isOwner, live } = useStudio();
  const [highestTeamLevel, setHighestTeamLevel] = useState<number | null>(null);

  // Solo para avisar si el equipo supera el próximo tope. Si falla, las medallas funcionan igual.
  useEffect(() => {
    const controller = new AbortController();

    listRunPokemon(run.id, controller.signal)
      .then((pokemon) => {
        if (!controller.signal.aborted) {
          setHighestTeamLevel(getHighestTeamLevel(pokemon));
        }
      })
      .catch(() => undefined);

    return () => controller.abort();
  }, [run.id, live.pokemon]);

  return (
    <StudioMain>
      <SectionHeader title="Progreso" description="Las medallas y los topes de tu recorrido." />
      <RunBadgesPanel
        runId={run.id}
        highestTeamLevel={highestTeamLevel}
        isOwner={isOwner}
        configureLink={
          <Link to={studioPath(run.id, 'settings')} className={secondaryButton}>
            Elegir juego
          </Link>
        }
        refreshKey={live.badges}
      />
    </StudioMain>
  );
}

export function SettingsSection() {
  const { run } = useStudio();

  return (
    <StudioMain>
      <SectionHeader
        title="Configuración"
        description="El juego y el desafío de tu aventura. De ellos salen las medallas y sus topes."
      />
      <RunConfigurationPanel runId={run.id} />
    </StudioMain>
  );
}

export function CollaboratorsSection() {
  const { run } = useStudio();

  return (
    <StudioMain>
      <SectionHeader
        title="Colaboradores"
        description="Pueden registrar y mover Pokémon y marcar medallas. La configuración y los overlays siguen siendo tuyos."
      />
      <CollaboratorsPanel runId={run.id} />
    </StudioMain>
  );
}

import { Icon, PartySlot } from '@runvista/ui';

import { BadgeIcon } from '../../runs/badges/BadgeIcon';
import { AdventureLandscape } from './art';
import {
  charizard,
  demoBadges,
  demoEarnedBadges,
  leveledUpCharizard,
  pikachu,
  spriteUrl,
  stateTeam,
  bulbasaur,
} from './demo-data';

const DEMO_TAG = 'Datos de demostración';

// Las medallas siguen un arco: cada una es un hito del camino. Coordenadas en % del contenedor.
const ARCH_BASE = 82;
const ARCH_HEIGHT = 56;

function archPoint(index: number) {
  const t = index / (demoBadges.length - 1);

  return { x: 7 + 86 * t, y: ARCH_BASE - 4 * ARCH_HEIGHT * t * (1 - t) };
}

const archControl = { x: 50, y: ARCH_BASE - 2 * ARCH_HEIGHT };

function archPath(upTo: number) {
  const u = upTo / (demoBadges.length - 1);
  const start = archPoint(0);
  const end = archPoint(upTo);
  const control = {
    x: start.x + u * (archControl.x - start.x),
    y: start.y + u * (archControl.y - start.y),
  };

  return `M${start.x} ${start.y}Q${control.x} ${control.y} ${end.x} ${end.y}`;
}

function PanelText({ title, children }: { title: string; children: string }) {
  return (
    <div className="landing-panel-text">
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

function MedalsArch() {
  const last = demoBadges.length - 1;

  return (
    <div
      className="landing-arch"
      role="img"
      aria-label={`Medallas de ejemplo: ${demoEarnedBadges} de ${demoBadges.length}`}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path
          d={archPath(last)}
          stroke="var(--color-text-muted)"
          strokeWidth="2"
          strokeDasharray="1 5"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          fill="none"
        />
        <path
          d={archPath(demoEarnedBadges - 1)}
          stroke="var(--color-brand)"
          strokeWidth="4"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          fill="none"
        />
      </svg>
      {demoBadges.map((badge, index) => {
        const point = archPoint(index);

        return (
          <span
            key={badge.key}
            className="landing-arch-badge"
            data-earned={index < demoEarnedBadges}
            style={{ left: `${point.x}%`, top: `${point.y}%` }}
          >
            <BadgeIcon
              colors={badge.colors}
              obtained={index < demoEarnedBadges}
              imageUrl={badge.imageUrl}
              className="landing-arch-icon"
              shadow={index < demoEarnedBadges}
            />
          </span>
        );
      })}
      <p className="landing-arch-count">
        <strong>{demoEarnedBadges}</strong> de {demoBadges.length}
      </p>
    </div>
  );
}

function SceneLayers() {
  return (
    <div className="landing-compose" aria-hidden="true">
      <div className="landing-compose-scene">
        <AdventureLandscape />
      </div>
      <div className="landing-piece landing-piece-team">
        {[bulbasaur, charizard, pikachu].map((member) => (
          <img key={member.id} src={spriteUrl(member.id)} alt="" width="34" height="34" />
        ))}
        <span>Equipo</span>
      </div>
      <div className="landing-piece landing-piece-badges">
        {demoBadges.slice(0, 4).map((badge, index) => (
          <BadgeIcon
            key={badge.key}
            colors={badge.colors}
            obtained={index < demoEarnedBadges}
            imageUrl={badge.imageUrl}
            className="h-6 w-6"
          />
        ))}
        <span>Medallas</span>
      </div>
      <div className="landing-piece landing-piece-item">
        <Icon name="layout" width="16" height="16" />
        <span>Objetos equipados</span>
      </div>
    </div>
  );
}

function ObsWindow() {
  return (
    <div className="landing-obs" aria-hidden="true">
      <div className="landing-obs-preview">
        <AdventureLandscape />
        <img
          className="landing-obs-actor"
          src={spriteUrl(charizard.id)}
          alt=""
          width="120"
          height="120"
        />
        <span className="landing-obs-live">Vista previa de la escena</span>
      </div>
      <div className="landing-obs-side">
        <p className="landing-obs-heading">Escenas</p>
        <p className="landing-obs-row">
          <Icon name="monitor" width="14" height="14" />
          Mi aventura
        </p>
        <p className="landing-obs-heading">Fuentes</p>
        <p className="landing-obs-row">
          <Icon name="monitor" width="14" height="14" />
          Cámara de juego
        </p>
        <p className="landing-obs-row landing-obs-row-active">
          <Icon name="layout" width="14" height="14" />
          Overlay de Runvista
          <small>Fuente de navegador</small>
        </p>
      </div>
    </div>
  );
}

function LiveSync() {
  return (
    <div className="landing-sync">
      <figure className="landing-sync-side">
        <div className="landing-sync-slot">
          <PartySlot slot={2} pokemon={charizard} />
        </div>
        <figcaption>Tu equipo, en la partida</figcaption>
      </figure>
      <span className="landing-sync-link" aria-hidden="true">
        <i />
      </span>
      <figure className="landing-sync-side">
        <div className="landing-sync-slot" data-updated="true">
          <PartySlot slot={2} pokemon={leveledUpCharizard} />
        </div>
        <figcaption>El mismo cambio, en el overlay</figcaption>
      </figure>
    </div>
  );
}

export function FeaturePanels() {
  return (
    <div className="landing-bento">
      <article className="landing-panel landing-panel-party">
        <PanelText title="Cada partida, en orden.">
          Equipo, caja y estado de cada Pokémon: activo, debilitado o fallecido. Todo al día,
          también mientras jugás.
        </PanelText>
        <div
          className="landing-state-row"
          role="group"
          aria-label="Ejemplo de equipo con distintos estados"
        >
          {stateTeam.map((member, index) => (
            <PartySlot key={member.id} slot={index + 1} pokemon={member} />
          ))}
        </div>
        <span className="landing-demo-tag">{DEMO_TAG}</span>
      </article>

      <article className="landing-panel landing-panel-medals">
        <PanelText title="Medallas que marcan el camino.">
          Registrá las medallas de cada región y seguí el progreso de tu run. Los topes de nivel se
          calculan con tu equipo.
        </PanelText>
        <MedalsArch />
        <span className="landing-demo-tag">{DEMO_TAG}</span>
      </article>

      <article className="landing-panel landing-panel-overlay">
        <PanelText title="Una escena, a tu manera.">
          Elegí qué muestra el overlay, ajustá su estilo y mostrá los objetos equipados de cada
          Pokémon.
        </PanelText>
        <SceneLayers />
      </article>

      <article className="landing-panel landing-panel-obs">
        <PanelText title="Llevala a OBS.">
          Pegá la URL del overlay en OBS como fuente de navegador. La escena se actualiza sola
          cuando cambiás tu partida.
        </PanelText>
        <ObsWindow />
      </article>

      <article className="landing-panel landing-panel-sync">
        <PanelText title="Tu gente, en la misma escena.">
          Invitá colaboradores a tu partida. Los cambios del equipo llegan al overlay en directo.
        </PanelText>
        <LiveSync />
        <span className="landing-demo-tag">{DEMO_TAG}</span>
      </article>
    </div>
  );
}

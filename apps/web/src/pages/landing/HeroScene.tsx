import { BrandMark, Icon, PartySlot } from '@runvista/ui';

import { BadgeIcon } from '../../runs/badges/BadgeIcon';
import { AdventureLandscape, ArtSlot } from './art';
import { bulbasaur, charizard, demoBadges, demoEarnedBadges, heroTeam, pikachu } from './demo-data';

const nextBadge = demoBadges[demoEarnedBadges];

/**
 * Escena de transmisión del hero: un paisaje de aventura con los Pokémon sobre la ruta
 * y, encima, el overlay real de Runvista (equipo, medallas y próxima medalla).
 */
export function HeroScene() {
  return (
    <figure className="landing-scene" aria-labelledby="scene-caption">
      <div className="hero-frame">
        <div className="hero-stage">
          <ArtSlot name="landing-hero-landscape" width={2400} height={1350} priority>
            <AdventureLandscape />
          </ArtSlot>
          <img
            className="hero-actor hero-actor-charizard"
            src={charizard.imageUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
          />
          <img
            className="hero-actor hero-actor-pikachu"
            src={pikachu.imageUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
          />
          <img
            className="hero-actor hero-actor-bulbasaur"
            src={bulbasaur.imageUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
          />
          <div className="hero-tags">
            <span className="hero-tag-title">
              <Icon name="monitor" width="14" height="14" />
              Escena de transmisión
            </span>
            <span className="hero-tag-demo">Datos de demostración</span>
          </div>
          <p className="hero-title">La aventura continúa.</p>
        </div>

        <div className="hero-hud">
          <div
            className="hero-badges"
            role="img"
            aria-label={`Medallas de ejemplo: ${demoEarnedBadges} de ${demoBadges.length}`}
          >
            {demoBadges.map((badge, index) => (
              <BadgeIcon
                key={badge.key}
                colors={badge.colors}
                obtained={index < demoEarnedBadges}
                imageUrl={badge.imageUrl}
                className="hero-badge"
                shadow={index < demoEarnedBadges}
              />
            ))}
          </div>
          <div className="hero-team" aria-label="Tu equipo Pokémon de ejemplo">
            {heroTeam.map((member, index) => (
              <PartySlot key={member.id} slot={index + 1} pokemon={member} />
            ))}
          </div>
          <div className="hero-lower">
            <span className="hero-lower-label">Próxima medalla</span>
            <span className="hero-lower-value">
              {nextBadge && (
                <BadgeIcon
                  colors={nextBadge.colors}
                  obtained={false}
                  imageUrl={nextBadge.imageUrl}
                  className="h-6 w-6"
                />
              )}
              {nextBadge?.leader}
            </span>
          </div>
        </div>
      </div>
      <figcaption id="scene-caption" className="landing-scene-caption">
        <span>Vista de ejemplo del módulo Pokémon.</span>
        <span className="inline-flex items-center gap-2">
          <BrandMark width="16" height="16" className="text-brand" />
          Diseñá tu overlay en Runvista.
        </span>
      </figcaption>
    </figure>
  );
}

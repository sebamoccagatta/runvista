import { BrandMark, buttonStyles, Icon } from '@runvista/ui';
import { Link } from 'react-router';

import { ArtSlot, FinaleHorizon } from './landing/art';
import { FeaturePanels } from './landing/FeaturePanels';
import { HeroScene } from './landing/HeroScene';

export function HomePage() {
  return (
    <main id="main-landing">
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-hero-grid">
          <div className="landing-intro">
            <h1 id="landing-title" className="landing-title">
              Tu próxima run merece una gran escena.
            </h1>
            <p className="landing-copy">
              Dale un lugar a la historia que estás jugando. Organizá tu desafío, creá su overlay y
              compartí cada avance con tu comunidad.
            </p>
            <div className="landing-actions">
              <Link to="/app" className={buttonStyles('primary')}>
                Entrar a mi estudio
                <Icon name="arrow-right" width="17" height="17" />
              </Link>
              <a href="#caracteristicas" className="landing-text-link">
                Conocer Runvista
              </a>
            </div>
            <p className="landing-note">Acceso con Twitch. Hoy, para tus partidas Pokémon.</p>
          </div>
          <HeroScene />
        </div>
      </section>

      <section
        id="caracteristicas"
        className="landing-features scroll-mt-28"
        aria-labelledby="capabilities-heading"
      >
        <h2 id="capabilities-heading" className="landing-features-title">
          Vos jugás. Tu historia se ve.
        </h2>
        <FeaturePanels />
      </section>

      <section className="landing-finale" aria-labelledby="start-heading">
        <div className="landing-finale-canvas">
          <ArtSlot
            name="landing-finale-horizon"
            className="landing-finale-art"
            width={2400}
            height={900}
          >
            <FinaleHorizon className="landing-finale-art" />
          </ArtSlot>
          <BrandMark className="landing-finale-beacon" />
        </div>
        <div className="landing-finale-inner">
          <h2 id="start-heading">La próxima escena es tuya.</h2>
          <p>Empezá por una partida. Hacé visible cada avance.</p>
          <Link to="/app" className={`${buttonStyles('primary')} landing-finale-action`}>
            Ir a mis partidas
            <Icon name="arrow-right" width="17" height="17" />
          </Link>
        </div>
      </section>
    </main>
  );
}

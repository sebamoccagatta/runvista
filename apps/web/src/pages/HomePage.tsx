import { BrandMark, buttonStyles, Icon, type IconName } from '@runvista/ui';
import { Link } from 'react-router';

const team = [
  { name: 'Verdín', level: 24, species: 'Bulbasaur', id: 1 },
  { name: 'Ignis', level: 42, species: 'Charizard', id: 6 },
  { name: 'Chispa', level: 18, species: 'Pikachu', id: 25 },
];

const features: { icon: IconName; title: string; description: string }[] = [
  {
    icon: 'library',
    title: 'Tu partida, en orden.',
    description:
      'Equipo, caja, bajas y medallas. El recorrido completo de tu desafío Pokémon, sin perder el hilo.',
  },
  {
    icon: 'layout',
    title: 'Tu escena, a tu manera.',
    description:
      'Distribuí el equipo, ajustá su estilo y llevá el overlay a OBS con una fuente de navegador.',
  },
  {
    icon: 'users',
    title: 'Tu gente, cerca.',
    description:
      'Invitá colaboradores a tu partida. Los cambios del equipo llegan al overlay automáticamente.',
  },
];

function BroadcastDemo() {
  return (
    <figure className="m-0 min-w-0" aria-labelledby="demo-caption">
      <div className="broadcast-demo">
        <div className="demo-toolbar">
          <span className="demo-toolbar-label">
            <Icon name="monitor" />
            <strong>Escena de transmisión</strong>
            <span>/</span>
            <span>Mi aventura</span>
          </span>
          <span className="demo-toolbar-status">Vista de ejemplo</span>
        </div>
        <div className="demo-body">
          <div className="demo-stage">
            <svg
              className="demo-stage-art"
              viewBox="0 0 900 450"
              preserveAspectRatio="xMidYMid slice"
              fill="none"
              aria-hidden="true"
            >
              <path fill="#292b3c" d="M0 0h900v450H0z" />
              <circle cx="565" cy="112" r="52" fill="#b9b2d9" />
              <path
                d="m-90 348 221-185 156 119L489 83l217 202 110-122 173 213v74H-90Z"
                fill="#44445b"
              />
              <path
                d="m-60 429 272-177 140 142 215-145 171 122 170-92 98 150H-60Z"
                fill="#30384b"
              />
              <path
                d="M472 450c-87-61-141-68-150-100s56-53 63-87c9-43-56-77-56-77"
                stroke="#8e858b"
                strokeWidth="28"
              />
              <path d="M0 400c175-56 262 49 421 4 200-58 310-42 479-25v71H0Z" fill="#202a37" />
              <path
                d="M50 80h24M62 68v24M750 97h12M756 91v12M707 47h8M711 43v8"
                stroke="#d5cce3"
                strokeOpacity=".45"
              />
            </svg>
            <p className="demo-stage-title">La aventura continúa.</p>
            <span className="demo-stage-caption">Escena ilustrativa</span>
            <div className="demo-team" aria-label="Tu equipo Pokémon de ejemplo">
              {team.map((member) => (
                <div key={member.id} className="demo-member">
                  <img
                    src={`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${member.id}.png`}
                    alt={member.species}
                    width="60"
                    height="58"
                  />
                  <span>{member.name}</span>
                  <small>Nv. {member.level}</small>
                </div>
              ))}
              {[4, 5, 6].map((slot) => (
                <div
                  className="demo-member demo-member-empty"
                  key={slot}
                  aria-label={`Posición ${slot} libre`}
                >
                  <span>+</span>
                </div>
              ))}
            </div>
          </div>
          <aside className="demo-inspector" aria-label="Detalles del ejemplo">
            <div>
              <h3>Una run con tu sello.</h3>
              <p>Lo que importa de tu partida, dentro de tu transmisión.</p>
            </div>
            <div>
              <div className="demo-progress-label">
                <span>Medallas</span>
                <span>3 de 8</span>
              </div>
              <div className="demo-badges" aria-hidden="true">
                {Array.from({ length: 8 }, (_, i) => (
                  <span className="demo-badge" data-earned={i < 3} key={i} />
                ))}
              </div>
            </div>
            <div className="demo-field">
              <span>Equipo</span>
              <span>3 / 6</span>
            </div>
            <div className="demo-field">
              <span>Salida</span>
              <span>Overlay OBS</span>
            </div>
            <div className="mt-auto flex items-center gap-2 text-[11px] text-[#b2b4c5]">
              <BrandMark width="21" height="21" className="text-[#ffbe98]" />
              Hecho con Runvista
            </div>
          </aside>
        </div>
      </div>
      <figcaption id="demo-caption" className="demo-caption">
        <span>Ejemplo visual del módulo Pokémon. Datos de demostración.</span>
        <span>Diseñá tu overlay en Runvista.</span>
      </figcaption>
    </figure>
  );
}

export function HomePage() {
  return (
    <main>
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-intro">
          <h1 id="landing-title" className="landing-title">
            Tu próxima run merece una gran escena.
          </h1>
          <div>
            <p className="landing-copy m-0">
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
            <p className="mt-3 text-[11px] text-text-secondary">
              Acceso con Twitch. Hoy, para tus partidas Pokémon.
            </p>
          </div>
        </div>
        <BroadcastDemo />
      </section>
      <section
        id="caracteristicas"
        className="landing-capabilities scroll-mt-28"
        aria-labelledby="capabilities-heading"
      >
        <h2 id="capabilities-heading">
          Vos jugás.
          <br />
          Tu historia se ve.
        </h2>
        <div className="landing-feature-list">
          {features.map((feature) => (
            <article key={feature.title}>
              <Icon name={feature.icon} width="25" height="25" />
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="landing-bottom" aria-labelledby="start-heading">
        <div>
          <h2 id="start-heading">La próxima escena es tuya.</h2>
          <p>Empezá por una partida. Hacé visible cada avance.</p>
        </div>
        <Link to="/app" className={buttonStyles('primary')}>
          Ir a mis partidas
          <Icon name="arrow-right" width="17" height="17" />
        </Link>
      </section>
    </main>
  );
}

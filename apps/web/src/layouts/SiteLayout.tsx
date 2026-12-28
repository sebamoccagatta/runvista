import { BrandMark, Icon } from '@runvista/ui';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';

import wodenIsotype from '../assets/woden/woden-isotipo-blanco.svg';
import { AuthControls } from '../components/AuthControls';

function Navigation({ creator = false }: { creator?: boolean }) {
  return (
    <nav aria-label="Navegación principal" className="site-nav">
      <NavLink to={creator ? '/app' : '/'} end={!creator} className="site-nav-link">
        {creator && <Icon name="library" />}
        <span>{creator ? 'Mis partidas' : 'Inicio'}</span>
      </NavLink>
      <NavLink to={creator ? '/' : '/app'} end={!creator ? false : true} className="site-nav-link">
        {creator && <Icon name="home" />}
        <span>{creator ? 'Inicio' : 'Mis partidas'}</span>
      </NavLink>
    </nav>
  );
}

export function SiteLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // La biblioteca. La partida abierta usa su propio contenedor (StudioShell).
  const creator = pathname.startsWith('/app');

  return (
    <div
      className={`runvista-shell ${creator ? 'creator-shell library-shell' : pathname === '/' ? 'public-shell' : 'utility-shell'}`}
    >
      <a href="#main-content" className="site-skip-link">
        Saltar al contenido
      </a>
      <header className="site-header">
        <div className="site-header-inner">
          <NavLink to="/" className="site-wordmark" aria-label="Runvista — Inicio">
            <BrandMark /> Runvista
          </NavLink>
          <div className="site-header-end">
            <Navigation creator={creator} />
            <AuthControls onHome={creator ? () => navigate('/') : undefined} />
          </div>
        </div>
      </header>
      <div id="main-content" tabIndex={-1} className={creator ? 'creator-content' : ''}>
        <Outlet />
      </div>
      <footer className="site-footer">
        <span>Runvista. Tu partida tiene una historia.</span>
        <span>Hecho para crear en directo · En desarrollo</span>
        <a
          className="site-footer-signature"
          href="https://www.instagram.com/createdbywoden/"
          target="_blank"
          rel="noopener noreferrer"
        >
          <img src={wodenIsotype} alt="" aria-hidden="true" width={16} height={16} />
          <span>Created by Woden</span>
        </a>
      </footer>
    </div>
  );
}

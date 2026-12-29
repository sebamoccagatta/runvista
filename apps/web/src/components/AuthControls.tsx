import { ActionMenu, buttonStyles } from '@runvista/ui';
import { useEffect, useState } from 'react';

import { apiUrl } from '../config/api-url';
import {
  closeSession,
  confirmSessionUser,
  loseSessionUser,
} from '../runs/recovery/pending-creates';

interface AuthenticatedUser {
  id: string;
  twitchId: string | null;
  displayName: string;
}

type AuthState =
  | { status: 'loading' }
  | { status: 'guest' }
  | { status: 'authenticated'; user: AuthenticatedUser }
  | { status: 'error' };

const buttonBase =
  'inline-flex min-h-10 items-center justify-center rounded-lg px-3 py-2 ' +
  'text-sm font-semibold transition-colors ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-accent';

interface AuthControlsProps {
  /** En móvil reemplaza identidad y «Salir» por un menú de cuenta que además lleva a Inicio. */
  onHome?: () => void;
}

export function AuthControls({ onHome }: AuthControlsProps = {}) {
  const [auth, setAuth] = useState<AuthState>({
    status: 'loading',
  });

  const [retryCount, setRetryCount] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    fetch(apiUrl('/api/auth/me'), {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 401) {
          return { status: 'guest' } as AuthState;
        }

        if (!response.ok) {
          throw new Error('Session request failed');
        }

        const data: unknown = await response.json();

        if (
          typeof data !== 'object' ||
          data === null ||
          !('user' in data) ||
          typeof data.user !== 'object' ||
          data.user === null ||
          !('id' in data.user) ||
          typeof data.user.id !== 'string' ||
          !('displayName' in data.user) ||
          typeof data.user.displayName !== 'string'
        ) {
          throw new Error('Invalid session response');
        }

        return {
          status: 'authenticated',
          user: data.user as AuthenticatedUser,
        } as AuthState;
      })
      .then((nextState) => {
        if (!controller.signal.aborted) {
          if (nextState.status === 'authenticated') {
            confirmSessionUser(nextState.user.id);
          } else {
            loseSessionUser();
          }

          setAuth(nextState);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          loseSessionUser();
          setAuth({ status: 'error' });
        }
      });

    return () => {
      controller.abort();
    };
  }, [retryCount]);

  function handleRetry() {
    setAuth({ status: 'loading' });
    setRetryCount((current) => current + 1);
  }

  async function handleLogout() {
    if (loggingOut) {
      return;
    }

    setLoggingOut(true);

    try {
      const response = await fetch(apiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Logout failed');
      }

      closeSession();
      setAuth({ status: 'guest' });
    } catch {
      // Una falla no garantiza que la sesión
      // haya sido revocada correctamente.
      setAuth({ status: 'error' });
    } finally {
      setLoggingOut(false);
    }
  }

  if (auth.status === 'loading') {
    return (
      <div
        aria-label="Comprobando sesión"
        role="status"
        className="h-10 w-36 animate-pulse rounded-xl bg-white/10"
      />
    );
  }

  if (auth.status === 'error') {
    return (
      <button
        type="button"
        onClick={handleRetry}
        className={`${buttonBase} border border-border text-text-secondary hover:bg-white/5`}
      >
        Reintentar conexión
      </button>
    );
  }

  if (auth.status === 'guest') {
    return (
      <a href={apiUrl('/api/auth/twitch/login')} className={buttonStyles('twitch')}>
        Iniciar con Twitch
      </a>
    );
  }

  return (
    <>
      {onHome && (
        <div className="md:hidden">
          <ActionMenu
            label={`Cuenta de ${auth.user.displayName}`}
            triggerClassName="size-11! rounded-full! border border-border bg-surface-raised text-sm font-bold"
            trigger={
              <span aria-hidden="true">{auth.user.displayName.trim().charAt(0).toUpperCase()}</span>
            }
            header={
              <>
                <p className="truncate text-sm font-semibold">{auth.user.displayName}</p>
                <p className="text-xs text-text-secondary">Sesión iniciada</p>
              </>
            }
            items={[
              { label: 'Inicio', icon: 'home', onSelect: onHome },
              { label: 'Salir', icon: 'arrow-right', onSelect: () => void handleLogout() },
            ]}
          />
        </div>
      )}
      <div className={`min-w-0 items-center gap-3 ${onHome ? 'hidden md:flex' : 'flex'}`}>
        <div className="site-auth-identity flex min-w-0 flex-col text-right">
          <span className="max-w-32 truncate text-xs font-semibold text-text-primary">
            {auth.user.displayName}
          </span>

          <span className="hidden text-[10px] text-text-secondary sm:block">Sesión iniciada</span>
        </div>

        <button
          type="button"
          disabled={loggingOut}
          onClick={() => void handleLogout()}
          className={`${buttonBase} border border-border text-text-secondary hover:bg-white/5 disabled:cursor-wait disabled:opacity-50`}
        >
          {loggingOut ? 'Cerrando...' : 'Salir'}
        </button>
      </div>
    </>
  );
}

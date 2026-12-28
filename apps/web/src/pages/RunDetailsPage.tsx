import { Card, buttonStyles } from '@runvista/ui';
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useParams } from 'react-router';

import { apiUrl } from '../config/api-url';
import { getRun, RunApiError } from '../runs/api/runs.api';
import { UnsettledWrites, UnsettledWritesContext } from '../runs/components/use-save-review';
import { RunLiveStatusNotice } from '../runs/live/RunLiveStatusNotice';
import { useRunLiveUpdates } from '../runs/live/use-run-live-updates';
import type { StudioContext } from '../runs/studio/studio-context';
import { legacyAnchorSection, studioPath } from '../runs/studio/studio-navigation';
import { StudioMain } from '../runs/studio/StudioSection';
import { StudioShell } from '../runs/studio/StudioShell';
import { getRunRole, primaryButton, secondaryButton, type Run } from '../runs/types';

type DetailState =
  | { status: 'loading' }
  | { status: 'ready'; run: Run }
  | { status: 'guest' }
  | { status: 'not-found' }
  | { status: 'error' };

/** Un 401, 404 o 400 dice algo definitivo sobre la partida; el resto es un fallo de la consulta. */
function failedState(error: unknown): DetailState {
  if (error instanceof RunApiError) {
    if (error.status === 401) {
      return { status: 'guest' };
    }

    if (error.status === 404 || error.status === 400) {
      return { status: 'not-found' };
    }
  }

  return { status: 'error' };
}

function DetailMessage({
  title,
  description,
  onRetry,
}: {
  title: string;
  description: string;
  onRetry?: () => void;
}) {
  return (
    <Card className="flex flex-col items-center px-6 py-12 text-center">
      <h1 className="font-display text-xl font-semibold">{title}</h1>

      <p className="mt-2 max-w-md text-sm leading-6 text-text-secondary">{description}</p>

      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {onRetry && (
          <button type="button" className={primaryButton} onClick={onRetry}>
            Reintentar
          </button>
        )}

        <Link to="/app" className={secondaryButton}>
          Volver a mis partidas
        </Link>
      </div>
    </Card>
  );
}

/**
 * Contenedor de la partida. Carga el run y abre la única conexión en vivo; las secciones son rutas
 * hijas, así que cambiar entre ellas no vuelve a pedir el run ni reconecta.
 */
export function RunDetailsPage() {
  const { id = '' } = useParams<{ id: string }>();

  return <RunStudio key={id} id={id} />;
}

function RunStudio({ id }: { id: string }) {
  const { hash, pathname } = useLocation();
  const [detail, setDetail] = useState<DetailState>({ status: 'loading' });
  const [retryCount, setRetryCount] = useState(0);
  // Del contenedor: cambiar de sección no pierde un guardado en curso ni levanta su bloqueo.
  const [unsettledWrites] = useState(() => new UnsettledWrites());

  useEffect(() => {
    const controller = new AbortController();

    getRun(id, controller.signal)
      .then((run) => {
        if (!controller.signal.aborted) {
          setDetail({ status: 'ready', run });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setDetail(failedState(error));
        }
      });

    return () => controller.abort();
  }, [id, retryCount]);

  function handleRetry() {
    setDetail({ status: 'loading' });
    setRetryCount((current) => current + 1);
  }

  const refreshRun = useCallback(async (): Promise<Run | null> => {
    try {
      const run = await getRun(id);

      setDetail({ status: 'ready', run });

      return run;
    } catch (error) {
      const failed = failedState(error);

      // Un fallo de la consulta no dice nada de la partida: se sigue mostrando lo que había.
      if (failed.status !== 'error') {
        setDetail(failed);
      }

      return null;
    }
  }, [id]);

  // Si otra persona cambia los Pokémon o las medallas, la sección abierta se entera sola. Si le
  // quitan el acceso o se borra la partida, se vuelve a pedir el run y se muestra que ya no está.
  const live = useRunLiveUpdates(detail.status === 'ready' ? id : undefined, handleRetry);

  const run = detail.status === 'ready' ? detail.run : null;

  // Un colaborador no ve la configuración, los overlays ni la gestión de colaboradores.
  // La API ya los rechaza: esto solo evita mostrar lo que no puede usar.
  const isOwner = run !== null && getRunRole(run) === 'OWNER';

  const legacySection = pathname === studioPath(id) ? legacyAnchorSection(hash) : undefined;

  if (legacySection) {
    return <Navigate replace to={studioPath(id, legacySection)} />;
  }

  return (
    <StudioShell run={run} isOwner={isOwner}>
      {run ? (
        <UnsettledWritesContext value={unsettledWrites}>
          <RunLiveStatusNotice status={live.status} onRetry={live.retry} />
          <Outlet
            context={
              {
                run,
                isOwner,
                live,
                onRunChange: (next) => setDetail({ status: 'ready', run: next }),
                refreshRun,
              } satisfies StudioContext
            }
          />
        </UnsettledWritesContext>
      ) : (
        <StudioMain>
          {detail.status === 'loading' && (
            <div role="status" aria-label="Cargando detalle de partida" className="space-y-5">
              <div aria-hidden="true" className="h-28 animate-pulse rounded-card bg-surface" />
              <div aria-hidden="true" className="h-56 animate-pulse rounded-card bg-surface" />
            </div>
          )}

          {detail.status === 'guest' && (
            <Card className="flex flex-col items-center px-6 py-12 text-center">
              <h1 className="font-display text-xl font-semibold">Iniciá sesión para continuar</h1>

              <p className="mt-2 max-w-md text-sm leading-6 text-text-secondary">
                Necesitás una sesión de Twitch activa para consultar esta partida.
              </p>

              <a
                href={apiUrl('/api/auth/twitch/login')}
                className={`${buttonStyles('twitch')} mt-6`}
              >
                Iniciar con Twitch
              </a>
            </Card>
          )}

          {detail.status === 'not-found' && (
            <DetailMessage
              title="No encontramos esta partida"
              description="Es posible que haya sido eliminada o que no tengas acceso a ella."
            />
          )}

          {detail.status === 'error' && (
            <DetailMessage
              title="No pudimos cargar la partida"
              description="Ocurrió un problema al consultar sus datos."
              onRetry={handleRetry}
            />
          )}
        </StudioMain>
      )}
    </StudioShell>
  );
}

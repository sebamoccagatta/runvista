import { buttonStyles } from '@runvista/ui';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { Icon, Card } from '@runvista/ui';

import { apiUrl } from '../config/api-url';
import { getRun, RunApiError } from '../runs/api/runs.api';
import { RunBadgesPanel } from '../runs/badges/RunBadgesPanel';
import { RunLiveStatusNotice } from '../runs/live/RunLiveStatusNotice';
import { useRunLiveUpdates } from '../runs/live/use-run-live-updates';
import { getHighestTeamLevel } from '../runs/badges/team-level';
import { CollaboratorsPanel } from '../runs/collaborators/CollaboratorsPanel';
import { leaveRun } from '../runs/collaborators/collaborators.api';
import { RunConfigurationPanel } from '../runs/configuration/RunConfigurationPanel';
import type { RunPokemon } from '../runs/pokemon/pokemon.api';
import { RunPokemonPanel } from '../runs/pokemon/RunPokemonPanel';

import {
  RUN_STATUS_LABELS,
  RUN_STATUS_STYLES,
  formatRunDate,
  getRunRole,
  primaryButton,
  secondaryButton,
  type Run,
} from '../runs/types';

type DetailState =
  | { status: 'loading' }
  | { status: 'ready'; run: Run }
  | { status: 'guest' }
  | { status: 'not-found' }
  | { status: 'error' };

const plannedSections = [
  {
    title: 'Capturas',
    description: 'Registro de encuentros y Pokémon obtenidos.',
    symbol: '◎',
  },
] as const;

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
    <Card className="flex min-h-72 flex-col items-center justify-center px-6 text-center">
      <div
        aria-hidden="true"
        className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-surface-raised text-2xl text-accent"
      >
        ◇
      </div>

      <h1 className="font-display text-xl font-semibold">{title}</h1>

      <p className="mt-3 max-w-md text-sm leading-6 text-text-secondary">{description}</p>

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

export function RunDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [detail, setDetail] = useState<DetailState>({
    status: 'loading',
  });

  const [retryCount, setRetryCount] = useState(0);

  // Lista de Pokémon que mantiene su panel; las medallas la usan para avisar si el
  // equipo supera el tope, y se actualiza sola con cada cambio.
  const [team, setTeam] = useState<RunPokemon[]>([]);

  // Cambia al guardar la configuración: el juego y el aumento de nivel definen los
  // topes de las medallas, así que ese panel vuelve a cargarse sin recargar la página.
  const [configurationVersion, setConfigurationVersion] = useState(0);

  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) {
      return;
    }

    const controller = new AbortController();

    getRun(id, controller.signal)
      .then((run) => {
        if (!controller.signal.aborted) {
          setDetail({
            status: 'ready',
            run,
          });
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        if (error instanceof RunApiError) {
          if (error.status === 401) {
            setDetail({ status: 'guest' });
            return;
          }

          if (error.status === 404 || error.status === 400) {
            setDetail({ status: 'not-found' });
            return;
          }
        }

        setDetail({ status: 'error' });
      });

    return () => controller.abort();
  }, [id, retryCount]);

  function handleRetry() {
    setDetail({ status: 'loading' });
    setRetryCount((current) => current + 1);
  }

  // Canal en vivo: si otra persona cambia los Pokémon o las medallas, esta página se
  // entera sola. Si le quitan el acceso o se borra la partida, se vuelve a pedir el run
  // y la página muestra que ya no está disponible.
  const live = useRunLiveUpdates(detail.status === 'ready' ? id : undefined, handleRetry);

  // Un colaborador no ve la configuración, los overlays ni la gestión de colaboradores.
  // La API ya los rechaza: esto solo evita mostrar lo que no puede usar.
  const isOwner = detail.status === 'ready' && getRunRole(detail.run) === 'OWNER';

  async function handleLeave() {
    if (!id || leaving) {
      return;
    }

    if (
      !window.confirm('¿Salir de esta partida? Dejás de ver y editar su equipo y sus medallas.')
    ) {
      return;
    }

    setLeaving(true);
    setLeaveError(null);

    try {
      await leaveRun(id);

      navigate('/app', { replace: true });
    } catch {
      setLeaveError('No pudimos sacarte de la partida. Intentá nuevamente.');
      setLeaving(false);
    }
  }

  if (!id) {
    return (
      <main className="mx-auto w-full max-w-6xl px-5 py-12">
        <DetailMessage
          title="Partida no disponible"
          description="No encontramos el identificador de esta partida."
        />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[1440px] px-5 py-6 sm:px-8 sm:py-8 lg:px-10">
      <Link
        to="/app"
        className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent"
      >
        <Icon name="arrow-left" className="h-4 w-4" />
        Mis partidas
      </Link>

      {detail.status === 'loading' && (
        <div role="status" aria-label="Cargando detalle de partida" className="mt-9 space-y-6">
          <div className="h-36 animate-pulse rounded-card bg-surface" />

          <div className="grid gap-5 sm:grid-cols-2">
            {[1, 2, 3, 4].map((item) => (
              <div
                key={item}
                className="h-44 animate-pulse rounded-card bg-surface"
                aria-hidden="true"
              />
            ))}
          </div>
        </div>
      )}

      {detail.status === 'guest' && (
        <div className="mt-9">
          <Card className="flex min-h-72 flex-col items-center justify-center px-6 text-center">
            <h1 className="font-display text-xl font-semibold">Iniciá sesión para continuar</h1>

            <p className="mt-3 max-w-md text-sm leading-6 text-text-secondary">
              Necesitás una sesión de Twitch activa para consultar esta partida.
            </p>

            <a href={apiUrl('/api/auth/twitch/login')} className={`${buttonStyles('twitch')} mt-6`}>
              Iniciar con Twitch
            </a>
          </Card>
        </div>
      )}

      {detail.status === 'not-found' && (
        <div className="mt-9">
          <DetailMessage
            title="No encontramos esta partida"
            description="Es posible que haya sido eliminada o que no tengas acceso a ella."
          />
        </div>
      )}

      {detail.status === 'error' && (
        <div className="mt-9">
          <DetailMessage
            title="No pudimos cargar la partida"
            description="Ocurrió un problema al consultar sus datos."
            onRetry={handleRetry}
          />
        </div>
      )}

      {detail.status === 'ready' && (
        <RunLiveStatusNotice status={live.status} onRetry={live.retry} />
      )}

      {detail.status === 'ready' && (
        <div className="mt-4 space-y-7">
          <header className="border-b border-border pb-5">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-text-secondary">
                    <Icon name="gamepad" className="h-4 w-4 text-accent" />
                    Partida Pokémon
                  </span>

                  {!isOwner && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                      <Icon name="users" className="h-3.5 w-3.5" />
                      Colaborás en esta partida
                    </span>
                  )}

                  <span
                    className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                      RUN_STATUS_STYLES[detail.run.status]
                    }`}
                  >
                    {RUN_STATUS_LABELS[detail.run.status]}
                  </span>
                </div>

                <h1 className="mt-2 break-words font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                  {detail.run.title}
                </h1>

                <p className="mt-2 max-w-2xl whitespace-pre-wrap break-words text-sm leading-6 text-text-secondary">
                  {detail.run.description || 'Esta aventura todavía no tiene una descripción.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
                <div>
                  <p className="text-xs text-text-secondary">Creada</p>
                  <p className="mt-1 text-xs font-medium">{formatRunDate(detail.run.createdAt)}</p>
                </div>

                <div>
                  <p className="text-xs text-text-secondary">Última actualización</p>
                  <p className="mt-1 text-xs font-medium">{formatRunDate(detail.run.updatedAt)}</p>
                </div>
              </div>
            </div>
          </header>

          <nav
            aria-label="Secciones de la partida"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-border pb-3 text-sm"
          >
            <a
              href="#equipo-partida"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg font-semibold text-text-primary focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Icon name="gamepad" className="h-4 w-4 text-accent" />
              Equipo
            </a>
            <a
              href="#progreso-partida"
              className="inline-flex min-h-10 items-center rounded-lg text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent"
            >
              Progreso
            </a>
            <a
              href="#administracion-partida"
              className="inline-flex min-h-10 items-center rounded-lg text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent"
            >
              Administración
            </a>
            {isOwner && (
              <Link
                to={`/app/runs/${detail.run.id}/overlays`}
                className="ml-auto inline-flex min-h-10 items-center gap-2 rounded-lg text-accent hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent"
              >
                <Icon name="monitor" className="h-4 w-4" />
                Editor de overlays
              </Link>
            )}
          </nav>

          <div id="equipo-partida" className="scroll-mt-24">
            <RunPokemonPanel
              runId={detail.run.id}
              onPokemonChange={setTeam}
              refreshKey={live.pokemon}
              afterTeam={
                <section
                  id="progreso-partida"
                  aria-label="Progreso de la partida"
                  className="scroll-mt-24"
                >
                  <RunBadgesPanel
                    key={`badges-${detail.run.id}-${configurationVersion}`}
                    runId={detail.run.id}
                    highestTeamLevel={getHighestTeamLevel(team)}
                    isOwner={isOwner}
                    refreshKey={live.badges}
                  />
                </section>
              }
            />
          </div>

          <section
            id="administracion-partida"
            aria-labelledby="run-modules-heading"
            className="scroll-mt-24 border-t border-border pt-7"
          >
            <div className="mb-5">
              <h2 id="run-modules-heading" className="font-display text-xl font-semibold">
                Administración de la partida
              </h2>

              <p className="mt-2 text-sm text-text-secondary">
                {isOwner
                  ? 'Configurá el juego, gestioná colaboradores y personalizá tus overlays.'
                  : 'Acá podés registrar Pokémon y marcar medallas de esta partida.'}
              </p>
            </div>

            <div className="grid items-start gap-5 sm:grid-cols-2">
              {isOwner && (
                <RunConfigurationPanel
                  key={detail.run.id}
                  runId={detail.run.id}
                  onSaved={() => setConfigurationVersion((version) => version + 1)}
                />
              )}

              {isOwner ? (
                <CollaboratorsPanel key={`collaborators-${detail.run.id}`} runId={detail.run.id} />
              ) : (
                <Card className="flex flex-col gap-4 p-6 sm:p-8">
                  <h3 className="font-display text-xl font-semibold">Tu participación</h3>

                  <p className="text-sm leading-6 text-text-secondary">
                    Sos colaborador de esta partida. Si ya no querés participar, podés salir en
                    cualquier momento; el dueño puede invitarte de nuevo.
                  </p>

                  {leaveError && (
                    <p role="alert" className="text-sm text-red-300">
                      {leaveError}
                    </p>
                  )}

                  <button
                    type="button"
                    className={secondaryButton}
                    disabled={leaving}
                    onClick={() => void handleLeave()}
                  >
                    {leaving ? 'Saliendo...' : 'Salir de esta partida'}
                  </button>
                </Card>
              )}

              {isOwner && (
                <Link
                  to={`/app/runs/${detail.run.id}/overlays`}
                  className="group flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 transition-colors hover:border-accent/40 focus-visible:outline-2 focus-visible:outline-accent sm:p-6"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div
                      aria-hidden="true"
                      className="flex h-11 w-11 items-center justify-center rounded-lg border border-accent/25 bg-accent/10 text-xs font-semibold text-accent"
                    >
                      OBS
                    </div>

                    <span className="text-xs text-text-muted">Disponible</span>
                  </div>

                  <div>
                    <h3 className="font-display text-lg font-semibold text-text-primary">
                      Overlays para OBS
                    </h3>

                    <p className="mt-2 text-sm leading-6 text-text-secondary">
                      Creá, personalizá y consultá los diseños de tu equipo Pokémon para tus
                      transmisiones.
                    </p>

                    <span className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-accent group-hover:underline">
                      Administrar overlays
                      <span aria-hidden="true">→</span>
                    </span>
                  </div>
                </Link>
              )}

              {isOwner &&
                plannedSections.map((section) => (
                  <Card
                    key={section.title}
                    className="flex flex-col gap-3 border-dashed bg-transparent p-4 opacity-75"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div aria-hidden="true" className="sr-only">
                        {section.symbol}
                      </div>

                      <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-text-secondary">
                        Próximamente
                      </span>
                    </div>

                    <div>
                      <h3 className="text-lg font-bold">{section.title}</h3>

                      <p className="mt-2 text-sm leading-6 text-text-secondary">
                        {section.description}
                      </p>
                    </div>
                  </Card>
                ))}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

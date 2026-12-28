import { useEffect, useState, type ReactNode } from 'react';

import { BADGE_REGION_NAMES, type BadgeRegion } from '@runvista/pokemon/badges';
import { Card, Icon } from '@runvista/ui';

import { RunApiError, getRejectedWriteMessage, isWriteOutcomeUnknown } from '../api/runs.api';
import { SaveReviewNotice } from '../components/SaveReviewNotice';
import { useSaveReview } from '../components/use-save-review';
import { secondaryButton } from '../types';

import { getRunBadges, setRunBadge, type RunBadge, type RunBadgesState } from './badges.api';
import { BadgeIcon } from './BadgeIcon';
import { isTeamOverCap } from './team-level';

interface RunBadgesPanelProps {
  runId: string;
  /**
   * Nivel más alto del equipo activo. Lo entrega la página con los datos del panel
   * de Pokémon, así la advertencia sigue los cambios sin recargar. Sin valor, no avisa.
   */
  highestTeamLevel?: number | null;
  /**
   * Solo el dueño puede elegir el juego. Un colaborador no tiene la configuración,
   * así que el mensaje de "sin juego" cambia para no pedirle algo que no puede hacer.
   */
  isOwner?: boolean;
  /** Acceso a la configuración, junto al aviso de que falta elegir el juego. */
  configureLink?: ReactNode;
  /**
   * Sube cuando otra persona cambió las medallas. Cada cambio vuelve a pedir el estado,
   * en silencio: no muestra "Cargando" ni reemplaza lo que ya se ve por un error.
   */
  refreshKey?: number;
}

type LoadState = 'loading' | 'ready' | 'guest' | 'error';

function describeBadge(badge: RunBadge): string {
  return `${badge.name}, líder ${badge.leader}, tope Nv. ${badge.levelCap}`;
}

interface RegionGroup {
  region: string;
  label: string;
  badges: RunBadge[];
}

/** Agrupa por región conservando el orden en que llegan las medallas. */
function groupByRegion(badges: readonly RunBadge[]): RegionGroup[] {
  const groups: RegionGroup[] = [];

  for (const badge of badges) {
    const last = groups.at(-1);

    if (last?.region === badge.region) {
      last.badges.push(badge);
    } else {
      const label = BADGE_REGION_NAMES[badge.region as BadgeRegion] ?? badge.region;

      groups.push({ region: badge.region, label, badges: [badge] });
    }
  }

  return groups;
}

export function RunBadgesPanel({
  runId,
  highestTeamLevel = null,
  isOwner = true,
  configureLink,
  refreshKey = 0,
}: RunBadgesPanelProps) {
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [state, setState] = useState<RunBadgesState | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const { review, check, clear, track, blocked } = useSaveReview('badges', async () => {
    setState(await getRunBadges(runId));

    return true;
  });

  useEffect(() => {
    const controller = new AbortController();

    getRunBadges(runId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;

        setState(result);
        setError(null);
        setLoadState('ready');
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;

        // Un refresco de fondo que falla no debe tapar las medallas que ya se ven.
        setLoadState((current) =>
          current === 'ready'
            ? current
            : cause instanceof RunApiError && cause.status === 401
              ? 'guest'
              : 'error',
        );
      });

    return () => controller.abort();
  }, [runId, retryCount, refreshKey]);

  async function toggle(badge: RunBadge) {
    if (pending.has(badge.key) || blocked || !state?.configured) return;

    const next = !badge.obtained;

    // Marcamos al instante y revertimos si el servidor no lo acepta.
    setState((current) =>
      current?.configured
        ? {
            ...current,
            badges: current.badges.map((item) =>
              item.key === badge.key ? { ...item, obtained: next } : item,
            ),
          }
        : current,
    );
    setPending((current) => new Set(current).add(badge.key));
    setError(null);
    clear();

    try {
      const result = await track(setRunBadge(runId, badge.key, next));

      setState((current) =>
        current?.configured
          ? {
              ...current,
              badges: current.badges.map((item) =>
                item.key === badge.key
                  ? { ...item, obtained: next, obtainedAt: result.obtainedAt }
                  : item,
              ),
            }
          : current,
      );
    } catch (cause) {
      if (isWriteOutcomeUnknown(cause)) {
        // Ni la marca nueva ni la anterior son seguras: manda lo que responda la API.
        await check();
        return;
      }

      setState((current) =>
        current?.configured
          ? {
              ...current,
              badges: current.badges.map((item) =>
                item.key === badge.key ? { ...item, obtained: badge.obtained } : item,
              ),
            }
          : current,
      );

      setError(
        cause instanceof RunApiError && cause.status === 401
          ? 'Tu sesión venció. Iniciá sesión nuevamente.'
          : (getRejectedWriteMessage(cause) ??
              'No pudimos guardar la medalla. Intentá nuevamente.'),
      );
    } finally {
      setPending((current) => {
        const copy = new Set(current);
        copy.delete(badge.key);
        return copy;
      });
    }
  }

  const badges = state?.configured ? state.badges : [];
  const obtainedCount = badges.filter((badge) => badge.obtained).length;
  const nextBadge = badges.find((badge) => !badge.obtained);
  const regionCount = groupByRegion(badges).length;
  const league = state?.configured ? (state.league ?? null) : null;

  return (
    <div className="space-y-5">
      <section aria-labelledby="badges-heading">
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 id="badges-heading" className="font-display text-xl font-semibold">
              Medallas
            </h2>

            {loadState === 'ready' && badges.length > 0 && (
              <p className="text-sm font-semibold text-brand tabular-nums">
                {obtainedCount} de {badges.length}
              </p>
            )}
          </div>

          <div className="mt-2 space-y-4">
            {loadState === 'loading' && (
              <p role="status" className="text-sm text-text-secondary">
                Cargando medallas...
              </p>
            )}

            {loadState === 'guest' && (
              <p className="text-sm text-text-secondary">
                Necesitás iniciar sesión para ver las medallas.
              </p>
            )}

            {loadState === 'error' && (
              <>
                <p role="alert" className="text-sm text-danger">
                  No pudimos cargar las medallas.
                </p>

                <button
                  type="button"
                  className={secondaryButton}
                  onClick={() => {
                    setLoadState('loading');
                    setRetryCount((count) => count + 1);
                  }}
                >
                  Reintentar
                </button>
              </>
            )}

            {loadState === 'ready' && state && !state.configured && (
              <>
                <p className="text-sm text-text-secondary">
                  {isOwner
                    ? 'Elegí el juego de la partida en la configuración para seguir sus medallas.'
                    : 'El dueño de la partida todavía no eligió el juego, así que no hay medallas para marcar.'}
                </p>
                {isOwner && configureLink}
              </>
            )}

            {loadState === 'ready' && state?.configured && badges.length === 0 && (
              <p className="text-sm text-text-secondary">
                Este juego todavía no tiene medallas cargadas.
              </p>
            )}

            {loadState === 'ready' && badges.length > 0 && (
              <>
                <div className="text-sm leading-6 text-text-secondary">
                  <p>
                    {nextBadge
                      ? `Próximo tope: Nv. ${nextBadge.levelCap} (líder ${nextBadge.leader}).`
                      : 'Todas las medallas de este juego están marcadas.'}
                  </p>
                  <p>Tocá una medalla para marcarla o desmarcarla.</p>
                </div>

                {nextBadge && isTeamOverCap(highestTeamLevel, nextBadge.levelCap) && (
                  <p role="status" className="text-sm font-semibold text-brand">
                    Tu equipo llega al Nv. {highestTeamLevel}, por encima del tope de{' '}
                    {nextBadge.leader} (Nv. {nextBadge.levelCap}).
                  </p>
                )}

                {groupByRegion(badges).map((group) => (
                  <div key={group.region}>
                    {/* Solo hace falta el título cuando el juego tiene más de una región. */}
                    {regionCount > 1 && (
                      <h3 className="mb-2 text-sm font-semibold text-text-secondary">
                        {group.label}
                      </h3>
                    )}

                    <ul className="badge-route">
                      {group.badges.map((badge) => (
                        <li key={badge.key}>
                          <button
                            type="button"
                            aria-pressed={badge.obtained}
                            aria-label={describeBadge(badge)}
                            title={describeBadge(badge)}
                            disabled={pending.has(badge.key) || blocked}
                            onClick={() => void toggle(badge)}
                            className="group flex h-full w-full flex-col items-center rounded-xl px-1 py-3 text-center transition-colors hover:bg-surface-raised disabled:opacity-60"
                          >
                            <span
                              className={`relative flex size-16 items-center justify-center rounded-full border-2 bg-surface-raised transition-colors ${
                                badge.obtained
                                  ? 'border-brand'
                                  : 'border-dashed border-subtle group-hover:border-accent'
                              }`}
                            >
                              <BadgeIcon
                                colors={badge.colors}
                                imageUrl={badge.imageUrl}
                                obtained={badge.obtained}
                                className="size-10"
                              />
                              {badge.obtained && (
                                <span className="absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full border-2 border-surface bg-brand text-on-brand">
                                  <Icon name="check" className="size-3.5 [stroke-width:3]" />
                                </span>
                              )}
                            </span>

                            <span className="mt-2 text-xs leading-4 font-semibold text-text-primary">
                              {badge.name}
                            </span>
                            <span className="mt-0.5 text-xs text-text-secondary">
                              {badge.leader}
                            </span>
                            <span className="text-xs text-text-secondary tabular-nums">
                              Nv. {badge.levelCap}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </>
            )}

            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}

            <SaveReviewNotice review={review} onCheck={() => void check()}>
              Las medallas de arriba son las que figuran guardadas ahora. Revisalas antes de volver
              a marcar.
            </SaveReviewNotice>
          </div>
        </Card>
      </section>

      {loadState === 'ready' && league && league.length > 0 && (
        <section aria-labelledby="league-heading">
          <Card className="p-5 sm:p-6">
            <h2 id="league-heading" className="font-display text-xl font-semibold">
              Liga Pokémon
            </h2>

            <ul className="mt-3 grid gap-x-8 sm:grid-cols-2 xl:grid-cols-5">
              {league.map((member) => (
                <li
                  key={member.name}
                  className="flex items-center justify-between gap-4 border-t border-border py-3 text-sm xl:block"
                >
                  <span className="font-semibold">
                    {member.name}
                    {member.role === 'champion' && (
                      <span className="ml-2 text-xs text-accent">Campeón</span>
                    )}
                  </span>

                  <span className="block text-text-secondary tabular-nums">
                    Nv. {member.levelCap}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}

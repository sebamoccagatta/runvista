import { getPokemonGame } from '@runvista/pokemon';
import { Icon, ModalDialog, buttonStyles, type IconName } from '@runvista/ui';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import {
  deleteRun,
  getRejectedWriteMessage,
  getRunErrorMessage,
  isWriteOutcomeUnknown,
  RunApiError,
  updateRun,
} from '../api/runs.api';
import { getRunBadges } from '../badges/badges.api';
import { leaveRun } from '../collaborators/collaborators.api';
import { LeaveRunDialog } from '../collaborators/LeaveRunDialog';
import { DeleteRunDialog } from '../components/DeleteRunDialog';
import { RunForm, type RunFormValues } from '../components/RunForm';
import { SaveReviewNotice } from '../components/SaveReviewNotice';
import { useSaveReview } from '../components/use-save-review';
import { CHALLENGE_LABELS, getRunConfiguration } from '../configuration/configuration.api';
import { RouteMotif } from '../library/RouteMotif';
import { LIBRARY_STATUS_COLORS } from '../library/status-colors';
import { RUN_STATUS_LABELS, formatRunDate, secondaryButton, type Run } from '../types';
import { useStudio } from './studio-context';
import { studioPath } from './studio-navigation';
import { StudioMain } from './StudioSection';

type GameInfo =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'unset' }
  | { status: 'ready'; game: string; challenge: string | null };

/**
 * Juego y modalidad. La configuración es solo del dueño; para un colaborador el juego sale de las
 * medallas, que sí puede consultar, y la modalidad no está disponible.
 */
async function loadGameInfo(
  runId: string,
  isOwner: boolean,
  signal: AbortSignal,
): Promise<GameInfo> {
  if (isOwner) {
    const configuration = await getRunConfiguration(runId, signal);

    return configuration
      ? {
          status: 'ready',
          game: getPokemonGame(configuration.gameId)?.name ?? configuration.gameId,
          challenge: CHALLENGE_LABELS[configuration.challengeType],
        }
      : { status: 'unset' };
  }

  const badges = await getRunBadges(runId, signal);

  return badges.configured
    ? {
        status: 'ready',
        game: getPokemonGame(badges.gameId)?.name ?? badges.gameId,
        challenge: null,
      }
    : { status: 'unset' };
}

function getLeaveErrorMessage(error: unknown): string {
  if (error instanceof RunApiError) {
    if (error.status === 401) {
      return 'Tu sesión expiró. Iniciá sesión nuevamente.';
    }

    if (error.status === 404) {
      return 'La partida ya no existe o ya no tenés acceso a ella.';
    }
  }

  return getRejectedWriteMessage(error) ?? 'No pudimos sacarte de la partida. Intentá nuevamente.';
}

function matchesRun(values: RunFormValues, run: Run): boolean {
  return (
    values.title === run.title &&
    values.description === run.description &&
    values.status === run.status
  );
}

function SectionLink({
  to,
  icon,
  title,
  description,
}: {
  to: string;
  icon: IconName;
  title: string;
  description: string;
}) {
  return (
    <Link
      to={to}
      className="group flex items-center gap-4 rounded-card border border-border bg-surface p-4 transition-colors hover:border-accent/50 sm:p-5"
    >
      <span
        aria-hidden="true"
        className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-surface-raised text-accent"
      >
        <Icon name={icon} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-lg font-semibold">{title}</span>
        <span className="mt-0.5 block text-sm leading-5 text-text-secondary">{description}</span>
      </span>
      <Icon
        name="arrow-right"
        className="size-4 text-brand transition-transform group-hover:translate-x-0.5"
      />
    </Link>
  );
}

export function SummarySection() {
  const { run, isOwner, live, onRunChange, refreshRun } = useStudio();
  const navigate = useNavigate();
  const runReview = useSaveReview('run', async () => (await refreshRun()) !== null);

  const [gameInfo, setGameInfo] = useState<GameInfo>({ status: 'loading' });

  const [action, setAction] = useState<'edit' | 'delete' | 'leave' | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Las medallas cambian con el juego: para un colaborador, su aviso en vivo también refresca esto.
  const gameVersion = isOwner ? 0 : live.badges;

  useEffect(() => {
    const controller = new AbortController();

    loadGameInfo(run.id, isOwner, controller.signal)
      .then((info) => {
        if (!controller.signal.aborted) {
          setGameInfo(info);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setGameInfo((current) => (current.status === 'loading' ? { status: 'error' } : current));
        }
      });

    return () => controller.abort();
  }, [run.id, isOwner, gameVersion]);

  function openAction(next: 'edit' | 'delete' | 'leave') {
    if (runReview.blocked) {
      return;
    }

    runReview.clear();
    setActionError(null);
    setAction(next);
  }

  /** Cerrar no levanta el bloqueo: si falta consultar la partida, el aviso pasa a la sección. */
  function closeAction() {
    setAction(null);
    setActionError(null);

    if (!runReview.blocked) {
      runReview.clear();
    }
  }

  /** `write` termina la acción si salió bien; su resultado desconocido nunca se da por hecho. */
  async function attempt(write: () => Promise<void>, getMessage: (error: unknown) => string) {
    if (busy || runReview.blocked) {
      return;
    }

    setBusy(true);
    setActionError(null);
    runReview.clear();

    try {
      await write();
    } catch (error) {
      if (isWriteOutcomeUnknown(error)) {
        // Si la partida ya no está disponible, el contenedor lo muestra y la sección se desmonta.
        await runReview.check();
      } else {
        setActionError(getMessage(error));
      }
    } finally {
      setBusy(false);
    }
  }

  function handleSave(values: RunFormValues) {
    return attempt(
      async () => {
        onRunChange({ ...run, ...(await runReview.track(updateRun(run.id, values))) });
        setAction(null);
      },
      (error) => getRunErrorMessage(error, 'update'),
    );
  }

  function handleDelete() {
    return attempt(
      async () => {
        await runReview.track(deleteRun(run.id));
        navigate('/app', { replace: true });
      },
      (error) => getRunErrorMessage(error, 'delete'),
    );
  }

  function handleLeave() {
    return attempt(async () => {
      await runReview.track(leaveRun(run.id));
      navigate('/app', { replace: true });
    }, getLeaveErrorMessage);
  }

  function reviewNotice(message: string) {
    return (
      <SaveReviewNotice review={runReview.review} onCheck={() => void runReview.check()}>
        {message}
      </SaveReviewNotice>
    );
  }

  return (
    <>
      <StudioMain>
        <header className="relative overflow-hidden rounded-card border border-border bg-surface p-5 sm:p-6">
          <div className="relative z-10 md:max-w-[62%]">
            <p
              className={`flex items-center gap-2 text-xs font-semibold ${LIBRARY_STATUS_COLORS[run.status]}`}
            >
              <span aria-hidden="true" className="size-2 rounded-full bg-current" />
              {RUN_STATUS_LABELS[run.status]}
              {!isOwner && (
                <span className="ml-2 inline-flex items-center gap-1.5 text-text-secondary">
                  <Icon name="users" className="size-3.5" />
                  Colaborás en esta partida
                </span>
              )}
            </p>

            <h1 className="mt-2 font-display text-2xl leading-tight font-semibold tracking-tight break-words sm:text-[28px]">
              {run.title}
            </h1>

            <p className="mt-2 max-w-2xl text-sm leading-6 break-words whitespace-pre-wrap text-text-secondary">
              {run.description || 'Esta aventura todavía no tiene una descripción.'}
            </p>

            {gameInfo.status === 'loading' ? (
              <p role="status" className="mt-3 text-sm text-text-muted">
                Consultando el juego…
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                {gameInfo.status === 'ready' && (
                  <>
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <Icon name="gamepad" className="size-4 text-accent" />
                      {gameInfo.game}
                    </span>
                    {gameInfo.challenge && (
                      <span className="text-text-secondary">{gameInfo.challenge}</span>
                    )}
                  </>
                )}
                {gameInfo.status === 'unset' && (
                  <>
                    <span className="text-text-secondary">El juego todavía no está elegido.</span>
                    {isOwner && (
                      <Link
                        to={studioPath(run.id, 'settings')}
                        className="inline-flex min-h-8 items-center font-bold text-brand hover:text-brand-hover"
                      >
                        Elegir juego
                      </Link>
                    )}
                  </>
                )}
                {gameInfo.status === 'error' && (
                  <span className="text-text-secondary">No pudimos consultar el juego.</span>
                )}
              </div>
            )}
          </div>

          <RouteMotif className="pointer-events-none absolute inset-y-0 right-0 hidden h-full w-[36%] md:block" />
        </header>

        <nav
          aria-label="Accesos de la partida"
          className={`grid gap-3 sm:gap-4 lg:grid-cols-2 ${isOwner ? 'xl:grid-cols-3' : ''}`}
        >
          <SectionLink
            to={studioPath(run.id, 'pokemon')}
            icon="ball"
            title="Pokémon"
            description="Equipo, caja y cementerio."
          />
          <SectionLink
            to={studioPath(run.id, 'progress')}
            icon="award"
            title="Progreso"
            description="Medallas y topes de nivel."
          />
          {isOwner && (
            <SectionLink
              to={studioPath(run.id, 'overlays')}
              icon="monitor"
              title="Overlays"
              description="Diseños y enlaces para OBS."
            />
          )}
        </nav>

        <section
          aria-label="Datos y acciones de la partida"
          className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border pt-4"
        >
          <p className="text-xs leading-5 text-text-secondary">
            Creada el {formatRunDate(run.createdAt)}. Actualizada el {formatRunDate(run.updatedAt)}.
          </p>

          {isOwner ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={secondaryButton}
                disabled={runReview.blocked}
                onClick={() => openAction('edit')}
              >
                Editar partida
              </button>
              <button
                type="button"
                className={`${buttonStyles('ghost')} text-danger! hover:bg-danger/10!`}
                disabled={runReview.blocked}
                onClick={() => openAction('delete')}
              >
                Eliminar partida
              </button>
            </div>
          ) : (
            <button
              type="button"
              className={secondaryButton}
              disabled={runReview.blocked}
              onClick={() => openAction('leave')}
            >
              Salir de esta partida
            </button>
          )}
        </section>

        {action === null &&
          reviewNotice(
            'Ya actualizamos los datos de la partida. Revisalos antes de repetir el cambio.',
          )}
      </StudioMain>

      {/* Fuera de <main>: su separación vertical movería el fondo de los diálogos. */}
      {isOwner && action === 'edit' && (
        <ModalDialog titleId="run-form-heading" locked={busy} onClose={closeAction}>
          <EditRunForm
            run={run}
            saving={busy}
            error={actionError}
            review={runReview}
            onCancel={closeAction}
            onSubmit={handleSave}
          />
        </ModalDialog>
      )}

      {isOwner && action === 'delete' && (
        <DeleteRunDialog
          run={run}
          deleting={busy}
          error={actionError}
          blocked={runReview.blocked}
          notice={reviewNotice(
            'La partida todavía figura en Runvista: revisala antes de volver a eliminarla.',
          )}
          onCancel={closeAction}
          onConfirm={() => void handleDelete()}
        />
      )}

      {!isOwner && action === 'leave' && (
        <LeaveRunDialog
          runTitle={run.title}
          leaving={busy}
          blocked={runReview.blocked}
          error={actionError}
          notice={reviewNotice(
            'Todavía tenés acceso a esta partida. Si querés salir, podés volver a intentarlo.',
          )}
          onCancel={closeAction}
          onConfirm={() => void handleLeave()}
        />
      )}
    </>
  );
}

/** Recuerda lo último enviado para comparar con la partida cuando el resultado no se conoce. */
function EditRunForm({
  run,
  saving,
  error,
  review,
  onCancel,
  onSubmit,
}: {
  run: Run;
  saving: boolean;
  error: string | null;
  review: ReturnType<typeof useSaveReview>;
  onCancel: () => void;
  onSubmit: (values: RunFormValues) => Promise<void>;
}) {
  const [sent, setSent] = useState<RunFormValues | null>(null);

  return (
    <RunForm
      run={run}
      saving={saving}
      error={error}
      submitBlocked={review.blocked}
      notice={
        <SaveReviewNotice review={review.review} onCheck={() => void review.check()}>
          {sent && matchesRun(sent, run)
            ? 'La partida ya muestra esos datos: no hace falta guardarlos otra vez.'
            : 'La partida todavía no muestra todos los cambios. Conservamos lo que escribiste: si querés, podés guardarlo otra vez.'}
        </SaveReviewNotice>
      }
      onCancel={onCancel}
      onSubmit={(values) => {
        setSent(values);

        return onSubmit(values);
      }}
    />
  );
}

import { useEffect, useState } from 'react';

import { Card } from '@runvista/ui';

import { RunApiError, getRejectedWriteMessage, isWriteOutcomeUnknown } from '../api/runs.api';
import { SaveReviewNotice } from '../components/SaveReviewNotice';
import { useSaveReview } from '../components/use-save-review';
import { formatRunDate, primaryButton, secondaryButton } from '../types';

import {
  buildInvitationUrl,
  createInvitation,
  listCollaborators,
  removeCollaborator,
  revokeInvitation,
  type CollaboratorsState,
  type CreatedInvitation,
} from './collaborators.api';

interface CollaboratorsPanelProps {
  runId: string;
}

type LoadState = 'loading' | 'ready' | 'error';

function getActionError(error: unknown): string {
  const rejected = getRejectedWriteMessage(error);

  if (rejected) {
    return rejected;
  }

  if (error instanceof RunApiError) {
    if (error.code === 'RUN_FULL') {
      return 'Esta partida ya tiene el máximo de colaboradores.';
    }

    if (error.code === 'TOO_MANY_INVITATIONS') {
      return 'Ya hay demasiadas invitaciones pendientes. Cancelá alguna para crear otra.';
    }
  }

  if (error instanceof RunApiError && error.status === 401) {
    return 'Tu sesión venció. Iniciá sesión nuevamente.';
  }

  if (error instanceof RunApiError && error.status === 404) {
    return 'Eso ya no existe. Actualizamos la lista.';
  }

  return 'No pudimos completar la acción. Intentá nuevamente.';
}

export function CollaboratorsPanel({ runId }: CollaboratorsPanelProps) {
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [data, setData] = useState<CollaboratorsState>({ collaborators: [], invitations: [] });
  const [retryCount, setRetryCount] = useState(0);

  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { review, check, clear, track, blocked } = useSaveReview('collaborators', async () => {
    setData(await listCollaborators(runId));

    return true;
  });

  useEffect(() => {
    const controller = new AbortController();

    listCollaborators(runId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setData(result);
          setLoadState('ready');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadState('error');
        }
      });

    return () => controller.abort();
  }, [runId, retryCount]);

  async function refresh() {
    try {
      setData(await listCollaborators(runId));
    } catch {
      setLoadState('error');
    }
  }

  async function handleCreate() {
    if (creating || blocked) {
      return;
    }

    setCreating(true);
    setError(null);
    clear();
    setCopied(false);

    try {
      setCreated(await track(createInvitation(runId)));
      await refresh();
    } catch (cause) {
      if (isWriteOutcomeUnknown(cause)) {
        await check();
      } else {
        setError(getActionError(cause));
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Sin permiso para el portapapeles: el enlace sigue visible para copiarlo a mano.
      setCopied(false);
    }
  }

  async function handleRevoke(invitationId: string) {
    if (busyId || blocked) {
      return;
    }

    setBusyId(invitationId);
    setError(null);
    clear();

    try {
      await track(revokeInvitation(runId, invitationId));

      // El enlace recién creado deja de servir: no lo seguimos mostrando.
      if (created?.invitationId === invitationId) {
        setCreated(null);
      }
    } catch (cause) {
      if (isWriteOutcomeUnknown(cause)) {
        await check();
        return;
      }

      setError(getActionError(cause));
    } finally {
      setBusyId(null);
    }

    await refresh();
  }

  async function handleRemove(userId: string, displayName: string) {
    if (busyId || blocked) {
      return;
    }

    if (
      !window.confirm(`¿Quitar a ${displayName} de esta partida? Pierde el acceso de inmediato.`)
    ) {
      return;
    }

    setBusyId(userId);
    setError(null);
    clear();

    try {
      await track(removeCollaborator(runId, userId));
    } catch (cause) {
      if (isWriteOutcomeUnknown(cause)) {
        await check();
        return;
      }

      setError(getActionError(cause));
    } finally {
      setBusyId(null);
    }

    await refresh();
  }

  const link = created ? buildInvitationUrl(created.token, window.location.origin) : null;

  return (
    <section aria-label="Accesos e invitaciones" className="max-w-3xl">
      <Card className="p-5 sm:p-6">
        {loadState === 'loading' && (
          <p role="status" className="text-sm text-text-secondary">
            Cargando colaboradores...
          </p>
        )}

        {loadState === 'error' && (
          <div className="space-y-4">
            <p role="alert" className="text-sm text-danger">
              No pudimos cargar los colaboradores.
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
          </div>
        )}

        {loadState === 'ready' && (
          <div className="space-y-6">
            <div className="space-y-3">
              <button
                type="button"
                className={primaryButton}
                disabled={creating || blocked}
                onClick={() => void handleCreate()}
              >
                {creating ? 'Creando enlace...' : 'Crear enlace de invitación'}
              </button>

              {created && link && (
                <div className="space-y-2 rounded-xl border border-accent/25 bg-accent/5 p-4">
                  <label htmlFor="invitation-link" className="block text-xs font-semibold">
                    Enlace de invitación
                  </label>

                  <div className="flex flex-wrap gap-2">
                    <input
                      id="invitation-link"
                      readOnly
                      value={link}
                      onFocus={(event) => event.currentTarget.select()}
                      className="min-w-0 flex-1 rounded-lg border border-border bg-canvas px-3 py-2 text-xs text-text-primary"
                    />

                    <button
                      type="button"
                      className={secondaryButton}
                      onClick={() => void handleCopy(link)}
                    >
                      {copied ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>

                  <p className="text-xs leading-5 text-text-secondary">
                    Se muestra una sola vez: si la cerrás, tendrás que crear otro. Sirve para una
                    sola persona y vence el {formatRunDate(created.expiresAt)}.
                  </p>
                </div>
              )}
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
              >
                {error}
              </p>
            )}

            <SaveReviewNotice review={review} onCheck={() => void check()}>
              Ya actualizamos las listas: revisalas antes de repetirlo. Si aparece una invitación
              que no esperabas, su enlace no se puede recuperar; cancelala y creá otra.
            </SaveReviewNotice>

            <div>
              <h2 className="mb-2 text-sm font-semibold">Invitaciones pendientes</h2>

              {data.invitations.length === 0 ? (
                <p className="text-sm text-text-secondary">No hay invitaciones pendientes.</p>
              ) : (
                <ul className="space-y-2">
                  {data.invitations.map((invitation) => (
                    <li
                      key={invitation.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-4 py-3"
                    >
                      <span className="text-sm text-text-secondary">
                        Creada el {formatRunDate(invitation.createdAt)} · vence el{' '}
                        {formatRunDate(invitation.expiresAt)}
                      </span>

                      <button
                        type="button"
                        className={secondaryButton}
                        disabled={busyId !== null || blocked}
                        onClick={() => void handleRevoke(invitation.id)}
                      >
                        Cancelar invitación
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h2 className="mb-2 text-sm font-semibold">Colaboradores de esta partida</h2>

              {data.collaborators.length === 0 ? (
                <p className="text-sm text-text-secondary">Todavía no hay colaboradores.</p>
              ) : (
                <ul className="space-y-2">
                  {data.collaborators.map((collaborator) => (
                    <li
                      key={collaborator.userId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-4 py-3"
                    >
                      <span className="min-w-0 text-sm">
                        <strong className="break-words">{collaborator.displayName}</strong>
                        <span className="text-text-secondary">
                          {' '}
                          · desde el {formatRunDate(collaborator.joinedAt)}
                        </span>
                      </span>

                      <button
                        type="button"
                        aria-label={`Quitar a ${collaborator.displayName}`}
                        className="inline-flex min-h-10 items-center justify-center rounded-xl border border-danger/30 px-3 text-sm font-semibold text-danger transition-colors hover:bg-danger/10 disabled:opacity-50"
                        disabled={busyId !== null || blocked}
                        onClick={() =>
                          void handleRemove(collaborator.userId, collaborator.displayName)
                        }
                      >
                        Quitar
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Card>
    </section>
  );
}

import { useEffect, useState } from 'react';

import { Card } from '@runvista/ui';

import { RunApiError } from '../api/runs.api';
import { formatRunDate, primaryButton, secondaryButton } from '../types';

import {
  buildInvitationUrl,
  CollaboratorApiError,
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
  if (error instanceof CollaboratorApiError) {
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
    if (creating) {
      return;
    }

    setCreating(true);
    setError(null);
    setCopied(false);

    try {
      setCreated(await createInvitation(runId));
      await refresh();
    } catch (cause) {
      setError(getActionError(cause));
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
    if (busyId) {
      return;
    }

    setBusyId(invitationId);
    setError(null);

    try {
      await revokeInvitation(runId, invitationId);

      // El enlace recién creado deja de servir: no lo seguimos mostrando.
      if (created?.invitationId === invitationId) {
        setCreated(null);
      }
    } catch (cause) {
      setError(getActionError(cause));
    } finally {
      setBusyId(null);
      await refresh();
    }
  }

  async function handleRemove(userId: string, displayName: string) {
    if (busyId) {
      return;
    }

    if (
      !window.confirm(`¿Quitar a ${displayName} de esta partida? Pierde el acceso de inmediato.`)
    ) {
      return;
    }

    setBusyId(userId);
    setError(null);

    try {
      await removeCollaborator(runId, userId);
    } catch (cause) {
      setError(getActionError(cause));
    } finally {
      setBusyId(null);
      await refresh();
    }
  }

  const link = created ? buildInvitationUrl(created.token, window.location.origin) : null;

  return (
    <section aria-labelledby="collaborators-heading">
      <Card className="p-6 sm:p-8">
        <div className="mb-6">
          <h3 id="collaborators-heading" className="text-xl font-bold">
            Colaboradores
          </h3>

          <p className="mt-2 text-sm text-text-secondary">
            Invitá a alguien a ayudarte en esta partida. Puede registrar y mover Pokémon y marcar
            medallas; la configuración y los overlays siguen siendo tuyos.
          </p>
        </div>

        {loadState === 'loading' && (
          <p role="status" className="text-sm text-text-secondary">
            Cargando colaboradores...
          </p>
        )}

        {loadState === 'error' && (
          <div className="space-y-4">
            <p role="alert" className="text-sm text-red-300">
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
                disabled={creating}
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
                      className="min-w-0 flex-1 rounded-lg border border-white/15 bg-canvas px-3 py-2 text-xs text-text-primary"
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
                className="rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-300"
              >
                {error}
              </p>
            )}

            <div>
              <h4 className="mb-2 text-sm font-semibold">Invitaciones pendientes</h4>

              {data.invitations.length === 0 ? (
                <p className="text-sm text-text-secondary">No hay invitaciones pendientes.</p>
              ) : (
                <ul className="space-y-2">
                  {data.invitations.map((invitation) => (
                    <li
                      key={invitation.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 px-4 py-3"
                    >
                      <span className="text-sm text-text-secondary">
                        Creada el {formatRunDate(invitation.createdAt)} · vence el{' '}
                        {formatRunDate(invitation.expiresAt)}
                      </span>

                      <button
                        type="button"
                        className={secondaryButton}
                        disabled={busyId !== null}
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
              <h4 className="mb-2 text-sm font-semibold">Colaboradores de esta partida</h4>

              {data.collaborators.length === 0 ? (
                <p className="text-sm text-text-secondary">Todavía no hay colaboradores.</p>
              ) : (
                <ul className="space-y-2">
                  {data.collaborators.map((collaborator) => (
                    <li
                      key={collaborator.userId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 px-4 py-3"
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
                        className="inline-flex min-h-10 items-center justify-center rounded-xl border border-red-400/20 px-3 text-sm font-semibold text-red-300 transition-colors hover:bg-red-400/10 disabled:opacity-50"
                        disabled={busyId !== null}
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

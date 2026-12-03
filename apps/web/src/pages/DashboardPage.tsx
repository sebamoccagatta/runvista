import { buttonStyles } from '@runvista/ui';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';

import { Icon } from '@runvista/ui';

import { apiUrl } from '../config/api-url';
import {
  createRun,
  deleteRun,
  getRunErrorMessage,
  listRuns,
  RunApiError,
  updateRun,
} from '../runs/api/runs.api';

import { DeleteRunDialog } from '../runs/components/DeleteRunDialog';
import { RunCard } from '../runs/components/RunCard';
import { RunForm, type RunFormValues } from '../runs/components/RunForm';

import { takePendingInvitation } from '../runs/collaborators/pending-invitation';

import { primaryButton, secondaryButton, type Run } from '../runs/types';

type LoadState = 'loading' | 'ready' | 'guest' | 'error';

type FormMode = { type: 'create' } | { type: 'edit'; run: Run } | null;

export function DashboardPage() {
  const navigate = useNavigate();

  const [runs, setRuns] = useState<Run[]>([]);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [retryCount, setRetryCount] = useState(0);

  const [formMode, setFormMode] = useState<FormMode>(null);
  const [deleteTarget, setDeleteTarget] = useState<Run | null>(null);

  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    listRuns(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) {
          return;
        }

        setRuns(data);
        setLoadState('ready');
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        if (error instanceof RunApiError && error.status === 401) {
          setRuns([]);
          setLoadState('guest');
          return;
        }

        setLoadState('error');
      });

    return () => {
      controller.abort();
    };
  }, [retryCount]);

  // El login con Twitch vuelve siempre a esta página. Si la persona venía de una
  // invitación, la retomamos una vez que la sesión ya está activa.
  useEffect(() => {
    if (loadState !== 'ready') {
      return;
    }

    const pending = takePendingInvitation();

    if (pending) {
      navigate(`/invite/${pending}`, { replace: true });
    }
  }, [loadState, navigate]);

  function handleRetry() {
    setLoadState('loading');
    setRetryCount((current) => current + 1);
  }

  function openCreateForm() {
    if (busy) {
      return;
    }

    setFormError(null);
    setFormMode({ type: 'create' });
  }

  function openEditForm(run: Run) {
    if (busy) {
      return;
    }

    setFormError(null);
    setFormMode({ type: 'edit', run });
  }

  function closeForm() {
    if (busy) {
      return;
    }

    setFormError(null);
    setFormMode(null);
  }

  function openDeleteDialog(run: Run) {
    if (busy) {
      return;
    }

    setDeleteError(null);
    setDeleteTarget(run);
  }

  function closeDeleteDialog() {
    if (busy) {
      return;
    }

    setDeleteError(null);
    setDeleteTarget(null);
  }

  function handleExpiredSession() {
    setRuns([]);
    setFormMode(null);
    setDeleteTarget(null);
    setFormError(null);
    setDeleteError(null);
    setLoadState('guest');
  }

  async function handleSave(values: RunFormValues): Promise<void> {
    if (!formMode || busy) {
      return;
    }

    setBusy(true);
    setFormError(null);

    try {
      if (formMode.type === 'create') {
        const created = await createRun({
          title: values.title,
          description: values.description,
        });

        setRuns((current) => [created, ...current]);
      } else {
        const updated = await updateRun(formMode.run.id, {
          title: values.title,
          description: values.description,
          status: values.status,
        });

        setRuns((current) => current.map((run) => (run.id === updated.id ? updated : run)));
      }

      setFormMode(null);
    } catch (error) {
      if (error instanceof RunApiError && error.status === 401) {
        handleExpiredSession();
        return;
      }

      setFormError(getRunErrorMessage(error, formMode.type === 'create' ? 'create' : 'update'));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(): Promise<void> {
    if (!deleteTarget || busy) {
      return;
    }

    setBusy(true);
    setDeleteError(null);

    try {
      await deleteRun(deleteTarget.id);

      setRuns((current) => current.filter((run) => run.id !== deleteTarget.id));

      setDeleteTarget(null);
    } catch (error) {
      if (error instanceof RunApiError && error.status === 401) {
        handleExpiredSession();
        return;
      }

      setDeleteError(getRunErrorMessage(error, 'delete'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-[1440px] px-5 py-7 sm:px-8 sm:py-10 lg:px-10">
      <header className="mb-9 flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            Mis partidas
          </h1>

          <p className="mt-2 max-w-xl text-sm leading-6 text-text-secondary">
            Tu biblioteca de aventuras. Prepará una partida y llevá su progreso a tu transmisión.
          </p>
        </div>

        {loadState === 'ready' && !formMode && (
          <button type="button" disabled={busy} className={primaryButton} onClick={openCreateForm}>
            <Icon name="plus" className="h-4 w-4" /> Nueva partida
          </button>
        )}
      </header>

      {loadState === 'loading' && (
        <div
          role="status"
          aria-label="Cargando partidas"
          className="space-y-3 rounded-2xl border border-border bg-surface px-5 py-2"
        >
          {[1, 2, 3].map((item) => (
            <div
              key={item}
              aria-hidden="true"
              className="h-24 animate-pulse rounded-xl bg-surface-raised"
            />
          ))}
        </div>
      )}

      {loadState === 'guest' && (
        <section className="grid gap-7 rounded-2xl border border-border bg-surface p-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start sm:p-10">
          <div
            aria-hidden="true"
            className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent/10 text-accent"
          >
            <Icon name="gamepad" className="h-8 w-8" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-semibold">Tus aventuras te esperan</h2>

            <p className="mt-3 max-w-md text-sm leading-6 text-text-secondary">
              Iniciá sesión con Twitch para crear tus partidas y acceder a tus desafíos.
            </p>

            <a href={apiUrl('/api/auth/twitch/login')} className={`${buttonStyles('twitch')} mt-6`}>
              Iniciar con Twitch
            </a>
          </div>
        </section>
      )}

      {loadState === 'error' && (
        <section className="rounded-2xl border border-danger/25 bg-surface p-7">
          <h2 className="font-display text-xl font-semibold">No pudimos cargar tus partidas</h2>

          <p className="mt-3 text-sm text-text-secondary">
            Revisá tu conexión e intentá nuevamente.
          </p>

          <button type="button" className={`${secondaryButton} mt-6`} onClick={handleRetry}>
            Reintentar
          </button>
        </section>
      )}

      {loadState === 'ready' && (
        <>
          {formMode && (
            <RunForm
              key={formMode.type === 'create' ? 'create' : formMode.run.id}
              run={formMode.type === 'edit' ? formMode.run : undefined}
              saving={busy}
              error={formError}
              onCancel={closeForm}
              onSubmit={handleSave}
            />
          )}

          {runs.length === 0 ? (
            <section className="grid gap-7 rounded-2xl border border-border bg-surface p-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start sm:p-10">
              <div
                aria-hidden="true"
                className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent/10 text-accent"
              >
                <Icon name="gamepad" className="h-8 w-8" />
              </div>
              <div>
                <p className="text-sm text-text-secondary">Sin partidas todavía</p>

                <h2 className="mt-2 font-display text-2xl font-semibold">
                  Tu próxima aventura comienza acá
                </h2>

                <p className="mt-3 max-w-lg text-sm leading-6 text-text-secondary">
                  Creá tu primer desafío, organizá su contenido y prepará una vista para tu stream.
                </p>

                {!formMode && (
                  <button
                    type="button"
                    className={`${primaryButton} mt-6`}
                    onClick={openCreateForm}
                  >
                    Crear mi primera partida
                  </button>
                )}
              </div>
            </section>
          ) : (
            <section
              aria-label="Listado de partidas"
              className="overflow-hidden rounded-2xl border border-border bg-surface"
            >
              <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
                <h2 className="font-display text-base font-semibold">Biblioteca</h2>

                <span className="text-sm text-text-secondary">
                  {runs.length} {runs.length === 1 ? 'partida' : 'partidas'}
                </span>
              </div>

              <div className="px-5 sm:px-6">
                {runs.map((run) => (
                  <RunCard
                    key={run.id}
                    run={run}
                    disabled={busy}
                    onEdit={openEditForm}
                    onDelete={openDeleteDialog}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {loadState === 'ready' && deleteTarget && (
        <DeleteRunDialog
          run={deleteTarget}
          deleting={busy}
          error={deleteError}
          onCancel={closeDeleteDialog}
          onConfirm={() => void handleDelete()}
        />
      )}
    </main>
  );
}

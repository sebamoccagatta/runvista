import { buttonStyles, Icon, ModalDialog } from '@runvista/ui';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';

import { apiUrl } from '../config/api-url';
import {
  createRun,
  deleteRun,
  getRunErrorMessage,
  isWriteOutcomeUnknown,
  listRuns,
  RunApiError,
  updateRun,
} from '../runs/api/runs.api';

import { DeleteRunDialog } from '../runs/components/DeleteRunDialog';
import { RunCard } from '../runs/components/RunCard';
import { RunForm, type RunFormValues } from '../runs/components/RunForm';

import { takePendingInvitation } from '../runs/collaborators/pending-invitation';
import { LibraryToolbar, type LibraryCounts } from '../runs/library/LibraryToolbar';
import { LibrarySkeleton } from '../runs/library/LibrarySkeleton';
import { RouteMotif } from '../runs/library/RouteMotif';
import { UnconfirmedWriteNotice } from '../runs/library/UnconfirmedWriteNotice';
import {
  canRecover,
  reviewUnconfirmedWrite,
  type UnconfirmedWrite,
  type WriteReview,
} from '../runs/library/unconfirmed-write';
import {
  filterLibraryRuns,
  readLibraryView,
  saveLibraryView,
  type LibraryFilter,
  type LibraryView,
} from '../runs/library/library-view';

import { getRunRole, primaryButton, secondaryButton, type Run } from '../runs/types';

type LoadState = 'loading' | 'ready' | 'guest' | 'error';

type FormMode =
  | { type: 'create'; values?: RunFormValues }
  | { type: 'edit'; run: Run; values?: RunFormValues }
  | null;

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

  // Si una escritura terminó con WRITE_OUTCOME_UNKNOWN, no se permite repetirla hasta confirmar
  // el estado consultando la biblioteca de nuevo. Lo escrito se conserva solo en memoria.
  const [unconfirmed, setUnconfirmed] = useState<UnconfirmedWrite | null>(null);
  const [review, setReview] = useState<WriteReview | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<LibraryView>(() => readLibraryView());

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

  const counts = useMemo<LibraryCounts>(
    () => ({
      all: runs.length,
      OWNER: runs.filter((run) => getRunRole(run) === 'OWNER').length,
      COLLABORATOR: runs.filter((run) => getRunRole(run) === 'COLLABORATOR').length,
    }),
    [runs],
  );

  const visibleRuns = useMemo(
    () => filterLibraryRuns(runs, { filter, query }),
    [runs, filter, query],
  );

  const writesBlocked = busy || (unconfirmed !== null && review === null);

  function handleRetry() {
    setLoadState('loading');
    setRetryCount((current) => current + 1);
  }

  function handleViewChange(next: LibraryView) {
    setView(next);
    saveLibraryView(next);
  }

  function resetFilters() {
    setFilter('all');
    setQuery('');
  }

  function openCreateForm() {
    if (writesBlocked) {
      return;
    }

    setFormError(null);
    setFormMode({ type: 'create' });
  }

  function openEditForm(run: Run) {
    if (writesBlocked) {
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
    if (writesBlocked) {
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
    clearUnconfirmed();
    setLoadState('guest');
  }

  function clearUnconfirmed() {
    setUnconfirmed(null);
    setReview(null);
    setVerifyError(null);
  }

  function holdUnconfirmed(write: UnconfirmedWrite) {
    setFormMode(null);
    setDeleteTarget(null);
    setReview(null);
    setVerifyError(null);
    setUnconfirmed(write);
  }

  // Solo vuelve a abrir el formulario: enviarlo de nuevo es siempre decisión de la persona.
  function recoverForm() {
    if (!unconfirmed || writesBlocked || !canRecover(unconfirmed, review)) {
      return;
    }

    setFormError(null);

    if (unconfirmed.type === 'create') {
      setFormMode({ type: 'create', values: unconfirmed.values });
    } else if (unconfirmed.type === 'edit') {
      const run = runs.find((item) => item.id === unconfirmed.run.id) ?? unconfirmed.run;

      setFormMode({ type: 'edit', run, values: unconfirmed.values });
    }
  }

  async function verifyLibrary(): Promise<void> {
    if (!unconfirmed || verifying) {
      return;
    }

    setVerifying(true);
    setVerifyError(null);

    try {
      const data = await listRuns();

      setRuns(data);
      setReview(reviewUnconfirmedWrite(unconfirmed, data));
      // La lista completa tiene que quedar a la vista para poder revisarla.
      resetFilters();
    } catch (error) {
      if (error instanceof RunApiError && error.status === 401) {
        handleExpiredSession();
        return;
      }

      setVerifyError('No pudimos revisar tu biblioteca. Intentá nuevamente.');
    } finally {
      setVerifying(false);
    }
  }

  async function handleSave(values: RunFormValues): Promise<void> {
    if (!formMode || writesBlocked) {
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

        setFormMode(null);
        navigate(`/app/runs/${encodeURIComponent(created.id)}`);
        return;
      }

      const updated = await updateRun(formMode.run.id, {
        title: values.title,
        description: values.description,
        status: values.status,
      });

      setRuns((current) => current.map((run) => (run.id === updated.id ? updated : run)));
      setFormMode(null);

      if (formMode.values) {
        clearUnconfirmed();
      }
    } catch (error) {
      if (error instanceof RunApiError && error.status === 401) {
        handleExpiredSession();
        return;
      }

      if (isWriteOutcomeUnknown(error)) {
        holdUnconfirmed(
          formMode.type === 'create'
            ? { type: 'create', values, knownRunIds: runs.map((run) => run.id) }
            : { type: 'edit', values, run: formMode.run },
        );
        return;
      }

      setFormError(getRunErrorMessage(error, formMode.type === 'create' ? 'create' : 'update'));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(): Promise<void> {
    if (!deleteTarget || writesBlocked) {
      return;
    }

    setBusy(true);
    setDeleteError(null);

    try {
      await deleteRun(deleteTarget.id);

      setRuns((current) => current.filter((run) => run.id !== deleteTarget.id));

      // El aviso pendiente sobre esta misma partida ya no tiene sentido.
      if (unconfirmed && unconfirmed.type !== 'create' && unconfirmed.run.id === deleteTarget.id) {
        clearUnconfirmed();
      }

      setDeleteTarget(null);
    } catch (error) {
      if (error instanceof RunApiError && error.status === 401) {
        handleExpiredSession();
        return;
      }

      if (isWriteOutcomeUnknown(error)) {
        holdUnconfirmed({ type: 'delete', run: deleteTarget });
        return;
      }

      setDeleteError(getRunErrorMessage(error, 'delete'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <main className="mx-auto w-full max-w-[1440px] space-y-3 px-5 py-3 sm:space-y-4 sm:px-8 sm:py-5 lg:px-10">
        <section className="relative grid overflow-hidden rounded-card border border-border bg-surface px-5 py-3.5 sm:min-h-36 sm:px-8">
          <div className="relative z-10 flex max-w-md flex-col justify-center gap-2">
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
              Mis partidas
            </h1>

            <p className="text-sm leading-6 text-text-secondary">
              Cada aventura tiene su propio camino.
            </p>

            {loadState === 'ready' && (
              <button
                type="button"
                disabled={writesBlocked}
                className={`${primaryButton} self-start`}
                onClick={openCreateForm}
              >
                <Icon name="plus" className="h-4 w-4" /> Nueva partida
              </button>
            )}
          </div>

          <RouteMotif className="pointer-events-none absolute inset-y-0 right-0 hidden h-full w-[48%] md:block" />
        </section>

        {loadState === 'ready' && unconfirmed && (
          <UnconfirmedWriteNotice
            write={unconfirmed}
            review={review}
            verifying={verifying}
            error={verifyError}
            onVerify={() => void verifyLibrary()}
            onRecover={recoverForm}
            onDismiss={clearUnconfirmed}
          />
        )}

        {loadState === 'loading' && <LibrarySkeleton view={view} />}

        {loadState === 'guest' && (
          <section className="grid gap-5 rounded-card border border-border bg-surface p-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start sm:p-8">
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

              <a
                href={apiUrl('/api/auth/twitch/login')}
                className={`${buttonStyles('twitch')} mt-6`}
              >
                Iniciar con Twitch
              </a>
            </div>
          </section>
        )}

        {loadState === 'error' && (
          <section className="rounded-card border border-danger/25 bg-surface p-5 sm:p-7">
            <h2 className="font-display text-xl font-semibold">No pudimos cargar tus partidas</h2>

            <p className="mt-3 text-sm text-text-secondary">
              Revisá tu conexión e intentá nuevamente.
            </p>

            <button type="button" className={`${secondaryButton} mt-6`} onClick={handleRetry}>
              Reintentar
            </button>
          </section>
        )}

        {loadState === 'ready' && runs.length === 0 && (
          <section className="grid gap-5 rounded-card border border-border bg-surface p-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start sm:p-8">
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

              <button
                type="button"
                disabled={writesBlocked}
                className={`${primaryButton} mt-6`}
                onClick={openCreateForm}
              >
                Crear mi primera partida
              </button>
            </div>
          </section>
        )}

        {loadState === 'ready' && runs.length > 0 && (
          <section aria-label="Listado de partidas" className="space-y-3 sm:space-y-4">
            <LibraryToolbar
              filter={filter}
              counts={counts}
              query={query}
              view={view}
              onFilterChange={setFilter}
              onQueryChange={setQuery}
              onViewChange={handleViewChange}
            />

            {visibleRuns.length === 0 ? (
              <div className="flex flex-col items-start gap-3 rounded-card border border-dashed border-border p-5 sm:p-7">
                <p className="font-semibold text-text-primary">No encontramos partidas</p>
                <p className="text-sm text-text-secondary">
                  Probá con otro texto o cambiá el filtro.
                </p>
                <button type="button" className={secondaryButton} onClick={resetFilters}>
                  Restablecer filtros
                </button>
              </div>
            ) : (
              <ul
                className={
                  view === 'list'
                    ? 'flex flex-col gap-3'
                    : 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3'
                }
              >
                {visibleRuns.map((run) => (
                  <li key={run.id} className="min-w-0">
                    <RunCard
                      run={run}
                      view={view}
                      disabled={writesBlocked}
                      onEdit={openEditForm}
                      onDelete={openDeleteDialog}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>

      {/* Fuera de <main>: su separación vertical movería el fondo de los diálogos. */}
      {loadState === 'ready' && formMode && (
        <ModalDialog titleId="run-form-heading" locked={busy} onClose={closeForm}>
          <RunForm
            key={formMode.type === 'create' ? 'create' : formMode.run.id}
            run={formMode.type === 'edit' ? formMode.run : undefined}
            initialValues={formMode.values}
            saving={busy}
            error={formError}
            onCancel={closeForm}
            onSubmit={handleSave}
          />
        </ModalDialog>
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
    </>
  );
}

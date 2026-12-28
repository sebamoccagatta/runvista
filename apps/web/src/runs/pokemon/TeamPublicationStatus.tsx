import { Icon } from '@runvista/ui';
import { useEffect, useState } from 'react';

import { isWriteOutcomeUnknown } from '../api/runs.api';
import { SaveReviewNotice } from '../components/SaveReviewNotice';
import { useSaveReview } from '../components/use-save-review';
import { secondaryButton } from '../types';
import {
  getPublicationErrorMessage,
  getTeamPublication,
  publishTeam,
  type TeamPublication,
} from './publication.api';

const dateTime = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  hour12: false,
});

interface TeamPublicationStatusProps {
  runId: string;
  /** Cambia cuando cambia el equipo: la API lo publica sola y la fecha queda vieja. */
  teamVersion: string;
}

/** Dos consultas pueden llegar desordenadas y la versión nunca baja: vale la más alta. */
function latest(current: TeamPublication | undefined, next: TeamPublication): TeamPublication {
  return current && (!next || next.version < current.version) ? current : next;
}

/**
 * Última publicación del equipo y recuperación manual. La API solo informa versión y fecha: no
 * alcanza para afirmar que falta publicar algo ni que OBS lo recibió, así que no se afirma.
 */
export function TeamPublicationStatus({ runId, teamVersion }: TeamPublicationStatusProps) {
  // `undefined`: todavía no se sabe.
  const [publication, setPublication] = useState<TeamPublication | undefined>(undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { review, check, clear, track, blocked } = useSaveReview('publication', async () => {
    const current = await getTeamPublication(runId);

    setPublication((previous) => latest(previous, current));
    setLoadFailed(false);

    return true;
  });

  useEffect(() => {
    const controller = new AbortController();

    getTeamPublication(runId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setPublication((previous) => latest(previous, result));
          setLoadFailed(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadFailed(true);
        }
      });

    return () => controller.abort();
  }, [runId, teamVersion]);

  async function handlePublish() {
    if (publishing || blocked) {
      return;
    }

    setPublishing(true);
    setPublished(false);
    setError(null);
    clear();

    try {
      const result = await track(publishTeam(runId));

      setPublication((previous) => latest(previous, result));
      setLoadFailed(false);
      setPublished(true);
    } catch (cause) {
      if (isWriteOutcomeUnknown(cause)) {
        await check();
      } else {
        setError(getPublicationErrorMessage(cause));
      }
    } finally {
      setPublishing(false);
    }
  }

  let status = 'Consultando la última publicación…';

  if (loadFailed) {
    status = 'No pudimos consultar la última publicación.';
  } else if (publication === null) {
    status = 'Todavía no se publicó.';
  } else if (publication) {
    status = `Última publicación: ${dateTime.format(new Date(publication.publishedAt))}.`;
  }

  return (
    <section
      aria-labelledby="team-publication-heading"
      className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Icon name="monitor" className="text-accent" />
        <div className="min-w-0 flex-1 basis-56">
          <h2 id="team-publication-heading" className="text-sm font-bold">
            Equipo en OBS
          </h2>
          <p className="text-xs leading-5 text-text-secondary">
            La publicación es automática. Usá el botón solo si OBS quedó desactualizado. {status}
          </p>
        </div>
        <button
          type="button"
          className={secondaryButton}
          disabled={publishing || blocked}
          onClick={() => void handlePublish()}
        >
          {publishing ? 'Publicando...' : 'Publicar ahora'}
        </button>
      </div>

      <p role="status" className={published ? 'text-sm text-success' : 'sr-only'}>
        {published
          ? 'Equipo publicado. Runvista no puede comprobar si OBS ya lo está mostrando.'
          : ''}
      </p>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <SaveReviewNotice review={review} onCheck={() => void check()}>
        Ya actualizamos la fecha de la última publicación. Comparala antes de volver a publicar.
      </SaveReviewNotice>
    </section>
  );
}

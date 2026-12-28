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

/** Estado del equipo en OBS. La publicación es automática; el botón la fuerza. */
export function TeamPublicationStatus({ runId, teamVersion }: TeamPublicationStatusProps) {
  // `undefined`: todavía no se sabe.
  const [publication, setPublication] = useState<TeamPublication | undefined>(undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { review, check, clear, blocked } = useSaveReview(async () => {
    setPublication(await getTeamPublication(runId));
    setLoadFailed(false);

    return true;
  });

  useEffect(() => {
    const controller = new AbortController();

    getTeamPublication(runId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setPublication(result);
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
      setPublication(await publishTeam(runId));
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
            Se publica solo cuando cambia el equipo. {status}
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
        {published ? 'Equipo publicado en OBS.' : ''}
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

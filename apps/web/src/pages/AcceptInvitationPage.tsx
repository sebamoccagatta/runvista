import { buttonStyles } from '@runvista/ui';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { Card } from '@runvista/ui';

import { apiUrl } from '../config/api-url';
import { RunApiError } from '../runs/api/runs.api';
import {
  acceptInvitation,
  CollaboratorApiError,
  isInvitationToken,
  previewInvitation,
  type InvitationPreview,
} from '../runs/collaborators/collaborators.api';
import { savePendingInvitation } from '../runs/collaborators/pending-invitation';
import { primaryButton, secondaryButton } from '../runs/types';

type PageState =
  | { status: 'loading' }
  | { status: 'ready'; preview: InvitationPreview }
  | { status: 'guest' }
  | { status: 'invalid' }
  | { status: 'error' };

function getAcceptProblem(error: unknown): 'guest' | 'invalid' | string {
  if (error instanceof RunApiError && error.status === 401) {
    return 'guest';
  }

  if (error instanceof CollaboratorApiError) {
    if (error.status === 404) {
      return 'invalid';
    }

    if (error.code === 'ALREADY_MEMBER') {
      return 'Ya participás en esta partida, así que esta invitación no hace falta.';
    }

    if (error.code === 'RUN_FULL') {
      return 'Esta partida ya tiene el máximo de colaboradores. Pedile al dueño que haga lugar.';
    }
  }

  return 'No pudimos aceptar la invitación. Intentá nuevamente.';
}

export function AcceptInvitationPage() {
  const { token = '' } = useParams<{ token: string }>();
  const navigate = useNavigate();

  const [state, setState] = useState<PageState>({ status: 'loading' });
  const [accepting, setAccepting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  // Un enlace mal escrito se descarta sin consultar a la API: se decide al renderizar,
  // no con un efecto.
  const malformed = !isInvitationToken(token);

  useEffect(() => {
    if (malformed) {
      return;
    }

    const controller = new AbortController();

    previewInvitation(token, controller.signal)
      .then((preview) => {
        if (!controller.signal.aborted) {
          setState({ status: 'ready', preview });
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        if (error instanceof RunApiError && error.status === 401) {
          setState({ status: 'guest' });
        } else if (error instanceof RunApiError && error.status === 404) {
          setState({ status: 'invalid' });
        } else {
          setState({ status: 'error' });
        }
      });

    return () => controller.abort();
  }, [token, malformed, retryCount]);

  async function handleAccept() {
    if (accepting) {
      return;
    }

    setAccepting(true);
    setProblem(null);

    try {
      const { runId } = await acceptInvitation(token);

      navigate(`/app/runs/${encodeURIComponent(runId)}`, { replace: true });
    } catch (error) {
      const result = getAcceptProblem(error);

      if (result === 'guest') {
        setState({ status: 'guest' });
      } else if (result === 'invalid') {
        setState({ status: 'invalid' });
      } else {
        setProblem(result);
      }

      setAccepting(false);
    }
  }

  const view: PageState = malformed ? { status: 'invalid' } : state;

  return (
    <main className="mx-auto w-full max-w-xl px-5 py-12 sm:py-16">
      <Card className="flex flex-col items-center px-6 py-10 text-center sm:px-10">
        {view.status === 'loading' && (
          <p role="status" className="text-sm text-text-secondary">
            Revisando la invitación...
          </p>
        )}

        {view.status === 'ready' && (
          <>
            <h1 className="text-2xl font-bold">Te invitaron a colaborar</h1>

            <p className="mt-4 text-sm leading-6 text-text-secondary">
              <strong className="text-text-primary">{view.preview.ownerName}</strong> te invita a
              colaborar en la partida{' '}
              <strong className="break-words text-text-primary">{view.preview.runTitle}</strong>.
            </p>

            <p className="mt-3 max-w-md text-xs leading-5 text-text-secondary">
              Vas a poder registrar y mover Pokémon y marcar medallas. No vas a poder cambiar la
              configuración, los overlays ni la partida.
            </p>

            {problem && (
              <p
                role="alert"
                className="mt-5 rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-300"
              >
                {problem}
              </p>
            )}

            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                className={primaryButton}
                disabled={accepting}
                onClick={() => void handleAccept()}
              >
                {accepting ? 'Aceptando...' : 'Aceptar invitación'}
              </button>

              <Link to="/app" className={secondaryButton}>
                Ahora no
              </Link>
            </div>
          </>
        )}

        {view.status === 'guest' && (
          <>
            <h1 className="text-2xl font-bold">Iniciá sesión para aceptar</h1>

            <p className="mt-4 max-w-md text-sm leading-6 text-text-secondary">
              Necesitás una sesión de Twitch para unirte a una partida. Al volver, retomamos esta
              invitación.
            </p>

            <a
              href={apiUrl('/api/auth/twitch/login')}
              className={buttonStyles('twitch')}
              onClick={() => savePendingInvitation(token)}
            >
              Iniciar con Twitch
            </a>
          </>
        )}

        {view.status === 'invalid' && (
          <>
            <h1 className="text-2xl font-bold">Esta invitación no sirve</h1>

            <p className="mt-4 max-w-md text-sm leading-6 text-text-secondary">
              Puede haber vencido, haberse usado o haber sido cancelada. Pedile al dueño de la
              partida un enlace nuevo.
            </p>

            <Link to="/app" className={`${secondaryButton} mt-7`}>
              Ir a mis partidas
            </Link>
          </>
        )}

        {view.status === 'error' && (
          <>
            <h1 className="text-2xl font-bold">No pudimos revisar la invitación</h1>

            <p className="mt-4 max-w-md text-sm leading-6 text-text-secondary">
              Ocurrió un problema al consultarla. Intentá nuevamente.
            </p>

            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                className={primaryButton}
                onClick={() => {
                  setState({ status: 'loading' });
                  setRetryCount((count) => count + 1);
                }}
              >
                Reintentar
              </button>

              <Link to="/app" className={secondaryButton}>
                Ir a mis partidas
              </Link>
            </div>
          </>
        )}
      </Card>
    </main>
  );
}

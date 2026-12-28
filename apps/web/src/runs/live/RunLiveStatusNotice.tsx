import { buttonStyles } from '@runvista/ui';
import { useRef } from 'react';

import { apiUrl } from '../../config/api-url';
import type { RunLiveStatus } from './use-run-live-updates';

const noticeStyles =
  'pointer-events-auto flex items-center gap-3 rounded-lg border bg-surface-raised px-4 py-2.5 text-sm shadow-lg';

/**
 * Avisa que la página dejó de actualizarse sola. Con la conexión sana no muestra nada.
 *
 * La región `status` queda siempre montada para que los lectores de pantalla anuncien los
 * cambios, y recibe el foco al reintentar porque el botón que lo tenía desaparece.
 */
export function RunLiveStatusNotice({
  status,
  onRetry,
}: {
  status: RunLiveStatus;
  onRetry: () => void;
}) {
  const regionRef = useRef<HTMLDivElement>(null);

  function handleRetry() {
    regionRef.current?.focus();
    onRetry();
  }

  return (
    <div
      ref={regionRef}
      role="status"
      aria-label="Sincronización de la partida"
      tabIndex={-1}
      className="pointer-events-none fixed inset-x-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 md:bottom-4 flex justify-center outline-none sm:justify-end"
    >
      {status === 'connected' && <span className="sr-only">Sincronización activa.</span>}

      {status === 'reconnecting' && (
        <div className={`${noticeStyles} border-border text-text-secondary`}>
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full bg-amber-300 motion-safe:animate-pulse"
          />
          Reconectando...
        </div>
      )}

      {status === 'offline' && (
        <div className={`${noticeStyles} border-amber-400/20`}>
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-amber-300" />

          <p>
            <span className="font-semibold text-amber-300">Sin sincronización.</span>{' '}
            <span className="text-text-secondary">Puede que veas datos desactualizados.</span>
          </p>

          <button type="button" className={buttonStyles('secondary', 'sm')} onClick={handleRetry}>
            Reintentar
          </button>
        </div>
      )}

      {status === 'signed-out' && (
        <div className={`${noticeStyles} border-amber-400/20`}>
          <p>
            <span className="font-semibold text-amber-300">Tu sesión venció.</span>{' '}
            <span className="text-text-secondary">Esta partida ya no se actualiza sola.</span>
          </p>

          <a href={apiUrl('/api/auth/twitch/login')} className={buttonStyles('twitch', 'sm')}>
            Iniciar con Twitch
          </a>
        </div>
      )}
    </div>
  );
}

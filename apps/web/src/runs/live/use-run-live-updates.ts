import { apiUrl } from '../../config/api-url';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Cuántas veces cambió cada dato desde otra pestaña o persona. Los paneles lo usan como
 * `refreshKey`: cuando sube, vuelven a pedir sus datos sin mostrar "Cargando".
 */
export interface RunLiveVersions {
  pokemon: number;
  badges: number;
}

/**
 * - `idle`: sin canal todavía (falta la partida o la primera conexión está en curso), o ya no
 *   corresponde tenerlo (se perdió el acceso, el navegador no lo soporta).
 * - `connected`: los cambios llegan solos.
 * - `reconnecting`: se cortó y se está reintentando.
 * - `offline`: se agotaron los reintentos; solo vuelve con `retry`.
 * - `signed-out`: la sesión venció. No es un problema de conexión: reintentar no sirve.
 */
export type RunLiveStatus = 'idle' | 'connected' | 'reconnecting' | 'offline' | 'signed-out';

export interface RunLiveUpdates extends RunLiveVersions {
  status: RunLiveStatus;
  /** Vuelve a intentar la conexión después de agotar los intentos automáticos. */
  retry: () => void;
}

// Backoff exponencial con jitter: 5 s, 10 s, 20 s, 40 s y después 60 s. Cubre un deploy
// o un reinicio del backend (unos minutos) sin martillar al servidor.
export const RECONNECT_BASE_DELAY_MS = 5_000;
export const RECONNECT_MAX_DELAY_MS = 60_000;
export const MAX_RECONNECT_ATTEMPTS = 8;
const RECONNECT_JITTER = 0.2;

export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const exponential = Math.min(
    RECONNECT_BASE_DELAY_MS * 2 ** Math.max(0, attempt - 1),
    RECONNECT_MAX_DELAY_MS,
  );

  // ±20 %: evita que todas las pestañas reconecten en el mismo instante.
  const jitter = 1 + (random() * 2 - 1) * RECONNECT_JITTER;

  return Math.round(exponential * jitter);
}

type ProbeResult = 'retry' | 'unauthenticated' | 'access-lost';

/**
 * EventSource no expone el estado HTTP del error. Para distinguir un corte temporal de un
 * rechazo definitivo se consulta la partida con la misma sesión: 401 es sesión vencida,
 * 403/404 es acceso perdido (o partida borrada). Cualquier otra cosa se reintenta.
 */
async function probeAccess(runId: string): Promise<ProbeResult> {
  try {
    const response = await fetch(apiUrl(`/api/runs/${encodeURIComponent(runId)}`), {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });

    if (response.status === 401) {
      return 'unauthenticated';
    }

    if (response.status === 403 || response.status === 404) {
      return 'access-lost';
    }

    return 'retry';
  } catch {
    // Backend caído o sin red: es temporal.
    return 'retry';
  }
}

/**
 * Mantiene abierto el canal en vivo de la partida. Cuando el dueño o un colaborador
 * cambian algo, el servidor avisa y la página se actualiza sola.
 *
 * `onAccessLost` se llama si le quitan el acceso a la persona o se borra la partida.
 */
export function useRunLiveUpdates(
  runId: string | undefined,
  onAccessLost: () => void,
): RunLiveUpdates {
  const [versions, setVersions] = useState<RunLiveVersions>({ pokemon: 0, badges: 0 });
  const [status, setStatus] = useState<RunLiveStatus>('idle');

  // Solo hace algo cuando los intentos automáticos se agotaron (ver `giveUp`).
  const retryRef = useRef<(() => void) | null>(null);
  const retry = useCallback(() => retryRef.current?.(), []);

  const accessLostRef = useRef(onAccessLost);

  useEffect(() => {
    accessLostRef.current = onAccessLost;
  }, [onAccessLost]);

  useEffect(() => {
    // Sin EventSource (entornos de prueba o navegadores muy viejos) la página sigue
    // funcionando: solo no se actualiza sola.
    if (!runId || typeof EventSource === 'undefined') {
      return;
    }

    const endpoint = `/api/runs/${encodeURIComponent(runId)}/events`;

    let active = true;
    let source: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    // Si la primera conexión sale bien no hace falta refrescar: los paneles recién cargaron.
    // Después de un error o de haber conectado antes, pudieron perderse avisos.
    let refreshOnConnect = false;

    function bump(key: keyof RunLiveVersions) {
      setVersions((current) => ({ ...current, [key]: current[key] + 1 }));
    }

    function disconnect() {
      source?.close();
      source = null;
    }

    function connect() {
      if (!active || source !== null) {
        return;
      }

      // La API puede estar en otro origen (Netlify -> Northflank): sin `withCredentials`
      // el navegador no envía la cookie de sesión y el canal respondería 401.
      const current = new EventSource(apiUrl(endpoint), { withCredentials: true });

      source = current;

      current.addEventListener('connected', () => {
        attempts = 0;
        setStatus('connected');

        if (refreshOnConnect) {
          bump('pokemon');
          bump('badges');
        }

        refreshOnConnect = true;
      });

      current.addEventListener('pokemon-changed', () => bump('pokemon'));
      current.addEventListener('badges-changed', () => bump('badges'));

      current.addEventListener('access-revoked', () => {
        active = false;
        disconnect();
        setStatus('idle');
        accessLostRef.current();
      });

      current.addEventListener('error', () => {
        if (!active || source !== current) {
          return;
        }

        refreshOnConnect = true;
        setStatus('reconnecting');

        // Mientras el navegador sigue reintentando por su cuenta no hay nada que hacer.
        // Si cerró la conexión (una respuesta HTTP de error: 401, 404, 429, 502 de un
        // deploy...), averiguamos si es definitivo antes de reintentar.
        if (current.readyState !== EventSource.CLOSED) {
          return;
        }

        disconnect();
        void handleClosed();
      });
    }

    function giveUp() {
      setStatus('offline');

      retryRef.current = () => {
        retryRef.current = null;
        attempts = 0;
        setStatus('reconnecting');
        connect();
      };
    }

    async function handleClosed() {
      if (!active || !runId) {
        return;
      }

      // También se consulta después del último intento: quedarse sin acceso no debe
      // mostrarse como un problema de conexión.
      const result = await probeAccess(runId);

      if (!active) {
        return;
      }

      if (result === 'unauthenticated') {
        // Sesión vencida: reintentar no sirve, hay que volver a iniciar sesión.
        active = false;
        setStatus('signed-out');
        return;
      }

      if (result === 'access-lost') {
        active = false;
        setStatus('idle');
        accessLostRef.current();
        return;
      }

      if (attempts >= MAX_RECONNECT_ATTEMPTS) {
        giveUp();
        return;
      }

      attempts += 1;

      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, reconnectDelay(attempts));
    }

    connect();

    return () => {
      active = false;
      retryRef.current = null;
      setStatus('idle');

      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
      }

      disconnect();
    };
  }, [runId]);

  return { ...versions, status, retry };
}

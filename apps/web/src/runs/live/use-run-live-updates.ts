import { apiUrl } from '../../config/api-url';
import { useEffect, useRef, useState } from 'react';

/**
 * Cuántas veces cambió cada dato desde otra pestaña o persona. Los paneles lo usan como
 * `refreshKey`: cuando sube, vuelven a pedir sus datos sin mostrar "Cargando".
 */
export interface RunLiveVersions {
  pokemon: number;
  badges: number;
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
): RunLiveVersions {
  const [versions, setVersions] = useState<RunLiveVersions>({ pokemon: 0, badges: 0 });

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
    let wasConnected = false;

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

        // Mientras la conexión estuvo caída pudieron perderse avisos: al volver,
        // se refresca todo. La primera conexión no lo necesita, los paneles ya cargaron.
        if (wasConnected) {
          bump('pokemon');
          bump('badges');
        }

        wasConnected = true;
      });

      current.addEventListener('pokemon-changed', () => bump('pokemon'));
      current.addEventListener('badges-changed', () => bump('badges'));

      current.addEventListener('access-revoked', () => {
        active = false;
        disconnect();
        accessLostRef.current();
      });

      current.addEventListener('error', () => {
        // Mientras el navegador sigue reintentando por su cuenta no hay nada que hacer.
        // Si cerró la conexión (una respuesta HTTP de error: 401, 404, 429, 502 de un
        // deploy...), averiguamos si es definitivo antes de reintentar.
        if (current.readyState !== EventSource.CLOSED || source !== current) {
          return;
        }

        disconnect();
        void handleClosed();
      });
    }

    async function handleClosed() {
      if (!active || attempts >= MAX_RECONNECT_ATTEMPTS || !runId) {
        return;
      }

      const result = await probeAccess(runId);

      if (!active) {
        return;
      }

      if (result === 'unauthenticated') {
        // Sesión vencida: reintentar no sirve. La próxima acción pedirá iniciar sesión.
        active = false;
        return;
      }

      if (result === 'access-lost') {
        active = false;
        accessLostRef.current();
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

      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
      }

      disconnect();
    };
  }, [runId]);

  return versions;
}

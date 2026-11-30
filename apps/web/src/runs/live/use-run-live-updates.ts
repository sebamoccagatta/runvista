import { useEffect, useRef, useState } from 'react';

/**
 * Cuántas veces cambió cada dato desde otra pestaña o persona. Los paneles lo usan como
 * `refreshKey`: cuando sube, vuelven a pedir sus datos sin mostrar "Cargando".
 */
export interface RunLiveVersions {
  pokemon: number;
  badges: number;
}

const RECONNECT_DELAY_MS = 10_000;
const MAX_RECONNECT_ATTEMPTS = 3;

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

      const current = new EventSource(endpoint);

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
        // Si cerró la conexión (por ejemplo, una respuesta HTTP de error), reintentamos
        // unas pocas veces y después dejamos de insistir.
        if (current.readyState !== EventSource.CLOSED) {
          return;
        }

        disconnect();

        if (!active || attempts >= MAX_RECONNECT_ATTEMPTS) {
          return;
        }

        attempts += 1;

        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, RECONNECT_DELAY_MS);
      });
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

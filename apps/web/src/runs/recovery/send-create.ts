import { isWriteOutcomeUnknown, RunApiError } from '../api/transport';
import { forgetPendingCreate, rememberPendingCreate, type PendingScope } from './pending-creates';

/**
 * Envía un alta con un id nuevo, o con `retryId` si la persona retoma la que quedó sin confirmar.
 *
 * El registro se borra solo cuando ya no hay dudas: la API respondió con la entidad, el id es de
 * otra cosa, o se rechazó el primer intento. Que se rechace un reintento no dice nada del anterior,
 * que todavía puede aparecer.
 *
 * Con `isWatched` en `false`, quien la envió ya no está en pantalla para contar que salió bien: el
 * registro queda, y la próxima consulta la encuentra por su id.
 */
export async function sendCreate<T>(
  scope: PendingScope,
  retryId: string | null,
  send: (id: string) => Promise<T>,
  isWatched: () => boolean = () => true,
): Promise<T> {
  const id = retryId ?? crypto.randomUUID();

  rememberPendingCreate(scope, id);

  try {
    const result = await send(id);

    if (isWatched()) {
      forgetPendingCreate(id);
    }

    return result;
  } catch (error) {
    const taken = error instanceof RunApiError && error.code === 'ID_CONFLICT';

    if (taken || (retryId === null && !isWriteOutcomeUnknown(error))) {
      forgetPendingCreate(id);
    }

    throw error;
  }
}

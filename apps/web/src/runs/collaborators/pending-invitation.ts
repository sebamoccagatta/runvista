import { isInvitationToken } from './collaborators.api';

const STORAGE_KEY = 'runvista.pendingInvitation';

/**
 * El inicio de sesión con Twitch siempre vuelve a /app y no admite una dirección de
 * retorno (agregarla abriría una redirección abierta). Para no perder el enlace de una
 * invitación, se recuerda solo en esta pestaña antes de ir al login y se retoma al volver.
 */
export function savePendingInvitation(token: string): void {
  if (!isInvitationToken(token)) {
    return;
  }

  try {
    window.sessionStorage.setItem(STORAGE_KEY, token);
  } catch {
    // Sin almacenamiento disponible: la persona abrirá el enlace otra vez.
  }
}

/** Devuelve la invitación recordada y la olvida, así solo se retoma una vez. */
export function takePendingInvitation(): string | null {
  try {
    const token = window.sessionStorage.getItem(STORAGE_KEY);

    window.sessionStorage.removeItem(STORAGE_KEY);

    return token !== null && isInvitationToken(token) ? token : null;
  } catch {
    return null;
  }
}

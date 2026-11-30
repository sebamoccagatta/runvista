import { timingSafeEqual } from 'node:crypto';

import { generateOAuthState } from './twitch.oauth.js';

const DEFAULT_TTL_MS = 10 * 60 * 1000;

// Solo se recuerdan los `state` ya usados, y únicamente hasta que vencen. Un state
// consumido exige una cookie firmada por el servidor, así que un anónimo no puede
// llenar este registro sin completar el inicio de sesión.
const MAX_CONSUMED_STATES = 10_000;

const COOKIE_VALUE_PATTERN = /^([a-f0-9]{64})\.(\d{1,16})$/;
const STATE_PATTERN = /^[a-f0-9]{64}$/;

export interface IssuedOAuthState {
  /** Valor que se envía a Twitch en el parámetro `state`. */
  state: string;
  /** Valor que se guarda en la cookie firmada: el state más el momento de emisión. */
  cookieValue: string;
}

/**
 * Valida el `state` de OAuth sin guardar nada por cada inicio de sesión.
 *
 * El estado pendiente vive en la cookie firmada del propio navegador, con su fecha de
 * emisión adentro. Así `GET /api/auth/twitch/login`, que es público, no consume memoria
 * del servidor y no se puede usar para bloquear los inicios de sesión de los demás.
 */
export class TwitchOAuthStateStore {
  private readonly consumed = new Map<string, number>();

  constructor(
    private readonly ttlMs = DEFAULT_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  issue(): IssuedOAuthState {
    const state = generateOAuthState();

    return { state, cookieValue: `${state}.${this.now()}` };
  }

  /**
   * Acepta el state una sola vez: debe coincidir con el de la cookie, no haber vencido
   * y no haberse usado antes.
   */
  consume(cookieValue: string | undefined, receivedState: string): boolean {
    const match = cookieValue ? COOKIE_VALUE_PATTERN.exec(cookieValue) : null;

    if (!match || !STATE_PATTERN.test(receivedState)) {
      return false;
    }

    const [, cookieState, issuedAt] = match as unknown as [string, string, string];

    const matches = timingSafeEqual(
      Buffer.from(cookieState, 'hex'),
      Buffer.from(receivedState, 'hex'),
    );

    const expiresAt = Number(issuedAt) + this.ttlMs;
    const currentTime = this.now();

    if (!matches || expiresAt <= currentTime) {
      return false;
    }

    this.removeExpired(currentTime);

    if (this.consumed.has(cookieState)) {
      return false;
    }

    this.consumed.set(cookieState, expiresAt);

    // Si se llenara, se descarta el más antiguo: es el más cercano a vencer.
    if (this.consumed.size > MAX_CONSUMED_STATES) {
      const oldest = this.consumed.keys().next().value;

      if (oldest !== undefined) {
        this.consumed.delete(oldest);
      }
    }

    return true;
  }

  private removeExpired(currentTime: number): void {
    for (const [state, expiresAt] of this.consumed) {
      if (expiresAt > currentTime) {
        // Las entradas se insertan en orden de vencimiento aproximado: al llegar a una
        // vigente no hace falta seguir.
        break;
      }

      this.consumed.delete(state);
    }
  }
}

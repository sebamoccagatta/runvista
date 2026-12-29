import { apiUrl } from '../../config/api-url';

const WRITE_OUTCOME_UNKNOWN = 'WRITE_OUTCOME_UNKNOWN';

/** Códigos con los que la API garantiza, en un `5xx`, que no se guardó nada. */
const REJECTED_WRITE_CODES: readonly (string | undefined)[] = ['DATABASE_BUSY', 'WRITES_PAUSED'];

export class RunApiError extends Error {
  /** Estado HTTP; `0` si no llegó ninguna respuesta. */
  readonly status: number;
  /** Código de error de la API (por ejemplo `QUOTA_EXCEEDED`), si la respuesta lo trae. */
  readonly code: string | null | undefined;

  constructor(message: string, status: number, code?: string | null, options?: ErrorOptions) {
    super(message, options);
    this.name = 'RunApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * No se sabe si la escritura se guardó: lo dijo la API, o la respuesta se perdió, no se entiende o
 * no alcanza para garantizarlo. Nunca se debe asumir que falló ni repetir la operación sin antes
 * volver a consultar los datos.
 */
export function isWriteOutcomeUnknown(error: unknown): boolean {
  return error instanceof RunApiError && error.code === WRITE_OUTCOME_UNKNOWN;
}

/** Lee el código de error de una respuesta fallida. Nunca lanza: sin cuerpo, devuelve undefined. */
export async function readErrorCode(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();

    if (typeof body === 'object' && body !== null && 'error' in body) {
      return typeof body.error === 'string' ? body.error : undefined;
    }
  } catch {
    // Sin cuerpo JSON, el estado HTTP alcanza.
  }

  return undefined;
}

function send(path: string, options: RequestInit): Promise<Response> {
  return fetch(apiUrl(path), { ...options, credentials: 'include', cache: 'no-store' });
}

/** Lectura: cualquier fallo es solo una consulta que no se pudo hacer. */
export async function requestRead(path: string, signal?: AbortSignal): Promise<unknown> {
  const response = await send(path, { method: 'GET', signal });

  if (!response.ok) {
    throw new RunApiError(
      `La API respondió con HTTP ${response.status}`,
      response.status,
      await readErrorCode(response),
    );
  }

  return response.json();
}

interface WriteRequest {
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}

function unknownOutcome(status: number, cause?: unknown): RunApiError {
  return new RunApiError(
    'No se pudo confirmar el resultado de la escritura',
    status,
    WRITE_OUTCOME_UNKNOWN,
    { cause },
  );
}

/**
 * Un `4xx` se decide antes de guardar, tanto en la API como en un intermediario. La excepción es
 * `408`: se venció la espera de un pedido que pudo haber llegado. Un `5xx` solo garantiza algo si
 * trae uno de los códigos con los que la API lo afirma.
 */
function isRejection(status: number, code: string | undefined): boolean {
  return (status >= 400 && status < 500 && status !== 408) || REJECTED_WRITE_CODES.includes(code);
}

async function sendWrite(path: string, { method, body }: WriteRequest): Promise<Response> {
  // Se arma antes de enviar: un dato que no se puede serializar es un error propio, no de la red.
  const options: RequestInit =
    body === undefined
      ? { method }
      : {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        };

  let response: Response;

  try {
    response = await send(path, options);
  } catch (cause) {
    // `fetch` no distingue entre un pedido que no salió y una respuesta que se perdió.
    throw unknownOutcome(0, cause);
  }

  if (!response.ok) {
    const code = await readErrorCode(response);

    if (!isRejection(response.status, code)) {
      throw unknownOutcome(response.status);
    }

    throw new RunApiError(`La API respondió con HTTP ${response.status}`, response.status, code);
  }

  return response;
}

async function readConfirmation<T>(
  response: Response,
  isValid: (data: unknown) => data is T,
): Promise<T> {
  let data: unknown;

  try {
    data = await response.json();
  } catch (cause) {
    throw unknownOutcome(response.status, cause);
  }

  if (!isValid(data)) {
    throw unknownOutcome(response.status);
  }

  return data;
}

/** Escritura que responde con un cuerpo. Sin uno que `isValid` acepte, no hay confirmación. */
export async function requestWrite<T>(
  path: string,
  request: WriteRequest,
  isValid: (data: unknown) => data is T,
): Promise<T> {
  return readConfirmation(await sendWrite(path, request), isValid);
}

/**
 * Alta con un id propuesto por la web. `created` es falso si la entidad ya existía: la API la
 * devuelve como está ahora, que puede no ser como se pidió (ADR 0012).
 */
export async function requestCreate<T>(
  path: string,
  body: { id: string },
  isValid: (data: unknown) => data is T,
): Promise<{ created: boolean; data: T }> {
  const response = await sendWrite(path, { method: 'POST', body });

  return { created: response.status === 201, data: await readConfirmation(response, isValid) };
}

/** Escritura que la API confirma con un `204`. Otro éxito no lo respondió ella. */
export async function requestWriteWithoutBody(path: string, request: WriteRequest): Promise<void> {
  const response = await sendWrite(path, request);

  if (response.status !== 204) {
    throw unknownOutcome(response.status);
  }
}

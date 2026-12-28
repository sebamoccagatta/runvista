/**
 * Pausa de escrituras (DT-1, ADR 0011): la primera respuesta ante un error que daña datos.
 *
 * Es estado del proceso, y no un parámetro de cada servicio, para que nadie pueda olvidarse de
 * pasarlo. Se fija una sola vez al arrancar, con `RUN_WRITES_PAUSED`: no hay ruta que lo cambie.
 */
let paused = false;

/** El dominio está en pausa: no se intentó guardar nada. */
export class WritesPausedError extends Error {
  constructor() {
    super('Writes are paused');
    this.name = 'WritesPausedError';
  }
}

export function setWritesPaused(value: boolean): void {
  paused = value;
}

export function assertWritesAllowed(): void {
  if (paused) {
    throw new WritesPausedError();
  }
}

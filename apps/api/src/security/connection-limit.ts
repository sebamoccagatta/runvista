/**
 * Cuenta conexiones simultáneas por clave (IP, usuario, overlay). Los topes globales del
 * canal en vivo protegen al servidor, pero se comparten entre todos: sin un tope por
 * actor, una sola persona podría ocuparlos todos y dejar sin overlays a los demás.
 */
export class ConnectionLimiter {
  private readonly counts = new Map<string, number>();

  /**
   * Reserva un lugar en cada clave, o ninguno si alguna está llena. Devuelve la función
   * que los libera, que se puede llamar más de una vez sin efecto extra.
   */
  tryAcquire(slots: ReadonlyArray<readonly [key: string, max: number]>): (() => void) | null {
    if (slots.some(([key, max]) => (this.counts.get(key) ?? 0) >= max)) {
      return null;
    }

    const keys = slots.map(([key]) => key);

    for (const key of keys) {
      this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    }

    let released = false;

    return () => {
      if (released) {
        return;
      }

      released = true;

      for (const key of keys) {
        const next = (this.counts.get(key) ?? 0) - 1;

        if (next > 0) {
          this.counts.set(key, next);
        } else {
          this.counts.delete(key);
        }
      }
    };
  }

  count(key: string): number {
    return this.counts.get(key) ?? 0;
  }
}

/** Contadores compartidos por los canales en vivo de OBS y de miembros. */
export const streamConnectionLimiter = new ConnectionLimiter();

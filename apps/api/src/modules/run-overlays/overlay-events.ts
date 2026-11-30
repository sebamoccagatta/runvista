export type OverlayEvent =
  | {
      type: 'team-published';
      runId: string;
      version: number;
    }
  | {
      // Cambiaron las medallas obtenidas o el juego que las define. Son datos en vivo.
      type: 'badges-changed';
      runId: string;
    }
  | {
      // Cambió la lista de Pokémon (alta, edición o movimiento). Solo les interesa a las
      // personas que tienen la partida abierta: OBS se entera por `team-published`.
      type: 'pokemon-changed';
      runId: string;
    }
  | {
      type: 'access-revoked';
      overlayId: string;
    }
  | {
      // Se quitó a un colaborador: su conexión abierta debe cerrarse.
      type: 'member-removed';
      runId: string;
      userId: string;
    }
  | {
      type: 'run-deleted';
      runId: string;
    }
  | {
      type: 'server-shutdown';
    };

type OverlayEventListener = (event: OverlayEvent) => void;

type ListenerRegistry = Map<string, Set<OverlayEventListener>>;

function addListener(registry: ListenerRegistry, runId: string, listener: OverlayEventListener) {
  let subscribers = registry.get(runId);

  if (!subscribers) {
    subscribers = new Set();
    registry.set(runId, subscribers);
  }

  subscribers.add(listener);

  let unsubscribed = false;

  return () => {
    if (unsubscribed) {
      return;
    }

    unsubscribed = true;

    const current = registry.get(runId);

    if (!current) {
      return;
    }

    current.delete(listener);

    if (current.size === 0) {
      registry.delete(runId);
    }
  };
}

function countListeners(registry: ListenerRegistry): number {
  let total = 0;

  for (const subscribers of registry.values()) {
    total += subscribers.size;
  }

  return total;
}

export class OverlayEventBus {
  // OBS y las personas con la partida abierta se cuentan por separado: tienen cupos
  // distintos y unas no deben quitarle lugar a las otras.
  private readonly listeners: ListenerRegistry = new Map();
  private readonly memberListeners: ListenerRegistry = new Map();

  subscribe(runId: string, listener: OverlayEventListener): () => void {
    return addListener(this.listeners, runId, listener);
  }

  subscribeMember(runId: string, listener: OverlayEventListener): () => void {
    return addListener(this.memberListeners, runId, listener);
  }

  getSubscriberCount(runId: string): number {
    return this.listeners.get(runId)?.size ?? 0;
  }

  getTotalSubscriberCount(): number {
    return countListeners(this.listeners);
  }

  getMemberSubscriberCount(runId: string): number {
    return this.memberListeners.get(runId)?.size ?? 0;
  }

  getTotalMemberSubscriberCount(): number {
    return countListeners(this.memberListeners);
  }

  publishTeam(runId: string, version: number): void {
    this.emit(runId, {
      type: 'team-published',
      runId,
      version,
    });
  }

  notifyBadges(runId: string): void {
    this.emit(runId, {
      type: 'badges-changed',
      runId,
    });
  }

  notifyPokemon(runId: string): void {
    this.emit(runId, {
      type: 'pokemon-changed',
      runId,
    });
  }

  removeMember(runId: string, userId: string): void {
    this.emit(runId, {
      type: 'member-removed',
      runId,
      userId,
    });
  }

  revokeOverlay(runId: string, overlayId: string): void {
    this.emit(runId, {
      type: 'access-revoked',
      overlayId,
    });
  }

  deleteRun(runId: string): void {
    this.emit(runId, {
      type: 'run-deleted',
      runId,
    });

    this.listeners.delete(runId);
    this.memberListeners.delete(runId);
  }

  shutdown(): void {
    const runIds = new Set([...this.listeners.keys(), ...this.memberListeners.keys()]);

    for (const runId of runIds) {
      this.emit(runId, {
        type: 'server-shutdown',
      });
    }

    this.listeners.clear();
    this.memberListeners.clear();
  }

  private emit(runId: string, event: OverlayEvent): void {
    const subscribers = [
      ...(this.listeners.get(runId) ?? []),
      ...(this.memberListeners.get(runId) ?? []),
    ];

    for (const listener of subscribers) {
      try {
        listener(event);
      } catch {
        // Un suscriptor defectuoso no debe impedir
        // la notificación a los demás.
      }
    }
  }
}

export const overlayEventBus = new OverlayEventBus();

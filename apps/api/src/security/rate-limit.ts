import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * Límites de solicitudes por IP, con ventana fija de un minuto. Cada regla tiene su
 * propio contador, así que inundar una ruta no agota el cupo de las demás.
 *
 * Es memoria de una sola instancia, igual que el resto del estado en vivo. Para escalar
 * horizontalmente habría que moverlo a un almacén compartido.
 */
export interface RateLimitRule {
  name: string;
  limit: number;
  windowMs: number;
  /** Decide si la regla aplica a la solicitud. Se usa la primera que coincida. */
  matches: (request: FastifyRequest) => boolean;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

const MAX_TRACKED_KEYS = 50_000;

interface Bucket {
  count: number;
  resetAt: number;
}

const SWEEP_INTERVAL_MS = 1_000;

export class FixedWindowRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private lastSweepAt = 0;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxKeys: number = MAX_TRACKED_KEYS,
  ) {}

  hit(key: string, limit: number, windowMs: number): RateLimitDecision {
    const currentTime = this.now();

    let bucket = this.buckets.get(key);

    if (!bucket || bucket.resetAt <= currentTime) {
      this.makeRoom(currentTime);

      // Un `Map` conserva el lugar de una clave renovada: sin quitarla, pasaría por la más antigua.
      this.buckets.delete(key);
      bucket = { count: 0, resetAt: currentTime + windowMs };
      this.buckets.set(key, bucket);
    }

    bucket.count += 1;

    return {
      allowed: bucket.count <= limit,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - currentTime) / 1000)),
    };
  }

  /** Cantidad de claves en memoria. Solo para pruebas. */
  get size(): number {
    return this.buckets.size;
  }

  // La memoria no puede crecer sin límite aunque lleguen IPs distintas todo el tiempo.
  // Barrer todo el mapa en cada solicitud sería cuadrático bajo una avalancha de IPs
  // distintas, así que el barrido de vencidos se hace como máximo una vez por segundo.
  private makeRoom(currentTime: number): void {
    if (this.buckets.size < this.maxKeys) {
      return;
    }

    if (currentTime - this.lastSweepAt >= SWEEP_INTERVAL_MS) {
      this.lastSweepAt = currentTime;

      for (const [key, bucket] of this.buckets) {
        if (bucket.resetAt <= currentTime) {
          this.buckets.delete(key);
        }
      }
    }

    // Si todo sigue vigente, se descarta lo más antiguo: es lo que está por vencer.
    while (this.buckets.size >= this.maxKeys) {
      const oldest = this.buckets.keys().next().value;

      if (oldest === undefined) {
        return;
      }

      this.buckets.delete(oldest);
    }
  }
}

const MINUTE_MS = 60_000;

function routePattern(request: FastifyRequest): string {
  // Fastify ya resolvió la ruta: se usa el patrón (`/api/runs/:id`), no la URL cruda,
  // para que una ruta codificada no cambie de categoría.
  return request.routeOptions.url ?? '';
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Reglas por defecto. Los topes son generosos para uso normal, incluso tras un NAT. */
export function createDefaultRateLimitRules(): RateLimitRule[] {
  return [
    {
      // Inicio de sesión: público y sin costo para quien lo llama.
      name: 'auth',
      limit: 20,
      windowMs: MINUTE_MS,
      matches: (request) => routePattern(request).startsWith('/api/auth/twitch'),
    },
    {
      name: 'invitations',
      limit: 30,
      windowMs: MINUTE_MS,
      matches: (request) => routePattern(request).startsWith('/api/invitations/'),
    },
    {
      // Abrir un canal en vivo (OBS o miembros). Cada conexión es larga.
      name: 'stream-connect',
      limit: 30,
      windowMs: MINUTE_MS,
      matches: (request) => routePattern(request).endsWith('/events'),
    },
    {
      // Datos públicos de OBS: cada overlay los pide al arrancar y tras cada aviso.
      name: 'obs-public',
      limit: 120,
      windowMs: MINUTE_MS,
      matches: (request) => routePattern(request).startsWith('/api/obs/overlays/'),
    },
    {
      name: 'writes',
      limit: 120,
      windowMs: MINUTE_MS,
      matches: (request) => !READ_METHODS.has(request.method),
    },
    {
      // Todo lo demás, incluidas las rutas que no existen.
      name: 'default',
      limit: 600,
      windowMs: MINUTE_MS,
      matches: () => true,
    },
  ];
}

export interface RateLimitOptions {
  rules?: readonly RateLimitRule[];
  limiter?: FixedWindowRateLimiter;
}

/** Hook `onRequest` que responde 429 al superar el límite de la primera regla que aplique. */
export function createRateLimitHook({
  rules = createDefaultRateLimitRules(),
  limiter = new FixedWindowRateLimiter(),
}: RateLimitOptions = {}) {
  return async function rateLimitHook(request: FastifyRequest, reply: FastifyReply) {
    const rule = rules.find((candidate) => candidate.matches(request));

    if (!rule) {
      return;
    }

    const decision = limiter.hit(`${rule.name}:${request.ip}`, rule.limit, rule.windowMs);

    if (decision.allowed) {
      return;
    }

    reply.header('Retry-After', String(decision.retryAfterSeconds));
    reply.header('Cache-Control', 'no-store');

    return reply.code(429).send({
      error: 'RATE_LIMITED',
      message: 'Too many requests',
    });
  };
}

import { STATUS_CODES } from 'node:http';

import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';

import { WritesPausedError } from '../db/write-pause.js';
import {
  DatabaseBusyError,
  WRITE_RETRY_AFTER_SECONDS,
  WriteOutcomeUnknownError,
} from '../db/write-transaction.js';
import { HistoryRateLimitedError } from '../modules/run-history/history-limits.js';
import { RunFinishedError } from '../modules/runs/run-write.js';

/**
 * Los errores no controlados (por ejemplo de Prisma) pueden traer nombres de tablas,
 * columnas o fragmentos de consultas. Para `5xx` se registra el error completo y el
 * cliente recibe un mensaje genérico. Los `4xx` de Fastify (JSON inválido, cuerpo
 * demasiado grande, etc.) ya están pensados para el cliente y se mantienen.
 */
export function securityErrorHandler(
  error: FastifyError,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  // Consta que no se guardó nada: se puede repetir. Cualquier otro error de la base sigue en 500.
  if (error instanceof DatabaseBusyError) {
    request.log.warn({ err: error, reason: error.reason }, 'Database busy');

    reply.header('Retry-After', String(WRITE_RETRY_AFTER_SECONDS));
    reply.header('Cache-Control', 'no-store');

    void reply.code(503).send({
      error: 'DATABASE_BUSY',
      message: 'Nothing was saved. Try again shortly',
    });

    return;
  }

  // El cambio pudo quedar guardado: sin `Retry-After`, para no invitar a duplicarlo.
  if (error instanceof WriteOutcomeUnknownError) {
    request.log.error({ err: error }, 'Write outcome unknown');

    void reply.code(500).send({
      error: 'WRITE_OUTCOME_UNKNOWN',
      message: 'The change may have been saved. Check before trying again',
    });

    return;
  }

  // Sin `Retry-After`: la levanta una persona y no se sabe cuándo.
  if (error instanceof WritesPausedError) {
    reply.header('Cache-Control', 'no-store');

    void reply.code(503).send({
      error: 'WRITES_PAUSED',
      message: 'Changes are temporarily paused. Nothing was saved',
    });

    return;
  }

  if (error instanceof RunFinishedError) {
    void reply.code(409).send({
      error: 'RUN_FINISHED',
      message: 'The run is finished and read-only',
    });

    return;
  }

  // La misma respuesta que el límite por IP: para el cliente es el mismo caso.
  if (error instanceof HistoryRateLimitedError) {
    reply.header('Retry-After', String(error.retryAfterSeconds));
    reply.header('Cache-Control', 'no-store');

    void reply.code(429).send({
      error: 'RATE_LIMITED',
      message: 'Too many requests',
    });

    return;
  }

  const statusCode =
    typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 600
      ? error.statusCode
      : 500;

  if (statusCode < 500) {
    request.log.info({ err: error }, 'Request rejected');

    // Misma forma que la respuesta por defecto de Fastify.
    void reply.code(statusCode).send({
      statusCode,
      ...(error.code && { code: error.code }),
      error: STATUS_CODES[statusCode] ?? 'Bad Request',
      message: error.message,
    });

    return;
  }

  request.log.error({ err: error }, 'Unhandled error');

  void reply.code(statusCode).send({
    statusCode,
    error: 'INTERNAL_SERVER_ERROR',
  });
}

import { STATUS_CODES } from 'node:http';

import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';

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

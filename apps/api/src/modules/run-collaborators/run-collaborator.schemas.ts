import { z } from 'zod';

export const collaboratorRunParamsSchema = z.strictObject({
  runId: z.uuid(),
});

export const invitationParamsSchema = z.strictObject({
  runId: z.uuid(),
  invitationId: z.uuid(),
});

export const collaboratorParamsSchema = z.strictObject({
  runId: z.uuid(),
  userId: z.uuid(),
});

// El formato del token no se valida acá: una invitación mal escrita, vencida o
// usada tiene que responder igual, para no darle pistas a quien prueba enlaces.
export const invitationTokenParamsSchema = z.strictObject({
  token: z.string().min(1).max(200),
});

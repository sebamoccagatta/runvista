import { createHash, randomBytes } from 'node:crypto';

/**
 * El enlace de invitación es un secreto de un solo uso. Se comparte el valor
 * completo y en la base solo se guarda su hash, así que una filtración de la
 * base no permite unirse a ningún run.
 */
export function generateInvitationToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function isValidInvitationToken(token: string): boolean {
  return /^[a-f0-9]{64}$/.test(token);
}

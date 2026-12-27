import type { DatabaseClient } from '../../db/prisma.js';
import { rejectWhenPoolIsBusy } from '../../db/write-transaction.js';
import { generateSession, hashSessionToken, isValidSessionToken } from './auth.session.js';

export interface SessionUser {
  id: string;
  displayName: string;
  twitchId: string | null;
}

export class AuthSessionService {
  constructor(private readonly prisma: DatabaseClient) {}

  async create(userId: string): Promise<string> {
    const session = generateSession();

    await this.prisma.session.create({
      data: {
        userId,
        tokenHash: session.tokenHash,
        expiresAt: session.expiresAt,
      },
    });

    // Solo el navegador recibirá este token original.
    // PostgreSQL conserva únicamente su hash.
    return session.token;
  }

  async resolveUser(token: unknown): Promise<SessionUser | null> {
    if (!isValidSessionToken(token)) {
      return null;
    }

    // Es la primera consulta de cada solicitud: si no hay conexión, todavía no se hizo nada.
    const session = await rejectWhenPoolIsBusy(() =>
      this.prisma.session.findFirst({
        where: {
          tokenHash: hashSessionToken(token),
          revokedAt: null,
          expiresAt: {
            gt: new Date(),
          },
        },
        select: {
          user: {
            select: {
              id: true,
              displayName: true,
              twitchId: true,
            },
          },
        },
      }),
    );

    return session?.user ?? null;
  }

  async revoke(token: unknown): Promise<boolean> {
    if (!isValidSessionToken(token)) {
      return false;
    }

    const result = await this.prisma.session.updateMany({
      where: {
        tokenHash: hashSessionToken(token),
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });

    return result.count > 0;
  }
}

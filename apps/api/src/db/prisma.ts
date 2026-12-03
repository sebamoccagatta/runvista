import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

import { resolveDatabasePoolSettings, type DatabasePoolSettings } from './pool-settings.js';

export { resolveDatabasePoolSettings, type DatabasePoolSettings } from './pool-settings.js';

export function createPrismaClient(
  databaseUrl: string,
  pool: DatabasePoolSettings = resolveDatabasePoolSettings({}),
): PrismaClient {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    ...pool,
  });

  return new PrismaClient({
    adapter,
  });
}

export type DatabaseClient = ReturnType<typeof createPrismaClient>;

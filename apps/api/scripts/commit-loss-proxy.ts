import { connect, createServer, type AddressInfo, type Socket } from 'node:net';

import { openTestDatabase } from '../src/db/open-test-database.js';
import type { DatabaseClient } from '../src/db/prisma.js';
import { resolveTestDatabaseUrl } from '../src/db/test-database.js';

/** La orden y su confirmación terminan en un byte nulo; `READ COMMITTED` no es una confirmación. */
const COMMIT = 'COMMIT\0';

interface ProxiedDatabase {
  client: DatabaseClient;
  /** Para darle el mismo proxy a una API levantada como proceso. */
  url: string;
  close: () => Promise<void>;
}

/**
 * Cliente de la base de pruebas a través de un proxy local que corta la conexión en el primer
 * `COMMIT`. Es un corte de red real, no un error simulado.
 *
 * Con `reachesServer`, PostgreSQL recibe el `COMMIT` y lo responde, pero la respuesta no llega.
 * Sin él, se corta antes de que el servidor lo reciba. Para el cliente son indistinguibles.
 */
export function openDatabaseLosingCommit(reachesServer: boolean): Promise<ProxiedDatabase> {
  return openThroughProxy({ reachesServer });
}

/**
 * Igual, pero el `COMMIT` se demora: la API ya terminó su trabajo y la transacción sigue abierta en
 * PostgreSQL hasta que se llama a `release`. `held` se cumple cuando el `COMMIT` sale de la API.
 */
export async function openDatabaseHoldingCommit(): Promise<
  ProxiedDatabase & { held: Promise<void>; release: () => void }
> {
  let release!: () => void;
  let arrive!: () => void;

  const released = new Promise<void>((resolve) => (release = resolve));
  const held = new Promise<void>((resolve) => (arrive = resolve));

  const database = await openThroughProxy({
    hold: async () => {
      arrive();
      await released;
    },
  });

  return { ...database, held, release };
}

/**
 * No evita ninguna protección: la dirección del proxy cumple las mismas reglas y la marca de la
 * base se comprueba a través de él.
 */
async function openThroughProxy(
  commit: { reachesServer: boolean } | { hold: () => Promise<void> },
): Promise<ProxiedDatabase> {
  const originalUrl = resolveTestDatabaseUrl(process.env);
  const target = new URL(originalUrl);
  const sockets = new Set<Socket>();

  const server = createServer((fromClient) => {
    const toServer = connect(Number(target.port), target.hostname.replace(/^\[|\]$/g, ''));
    let committing = false;

    const cut = () => {
      fromClient.destroy();
      toServer.destroy();
    };

    for (const socket of [fromClient, toServer]) {
      sockets.add(socket);
      socket.on('error', cut);
      socket.on('close', cut);
    }

    fromClient.on('data', (chunk) => {
      if ('hold' in commit) {
        if (chunk.includes(COMMIT)) {
          // Mientras espera la confirmación, el cliente no envía nada más por esta conexión.
          void commit.hold().then(() => toServer.write(chunk));
        } else {
          toServer.write(chunk);
        }

        return;
      }

      committing ||= chunk.includes(COMMIT);

      if (committing && !commit.reachesServer) {
        cut();
      } else {
        toServer.write(chunk);
      }
    });

    toServer.on('data', (chunk) => {
      if (!committing) {
        fromClient.write(chunk);
      } else if (chunk.includes(COMMIT)) {
        // PostgreSQL confirma con la etiqueta `COMMIT`: a partir de acá ya está guardado.
        cut();
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const url = new URL(originalUrl);
  url.hostname = '127.0.0.1';
  url.port = String((server.address() as AddressInfo).port);

  let client: DatabaseClient;

  try {
    process.env.TEST_DATABASE_URL = url.href;
    client = await openTestDatabase();
  } finally {
    process.env.TEST_DATABASE_URL = originalUrl;
  }

  return {
    client,
    url: url.href,
    close: async () => {
      await client.$disconnect();
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

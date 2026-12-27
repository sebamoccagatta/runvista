import { connect, createServer, type AddressInfo, type Socket } from 'node:net';

import { openTestDatabase } from '../src/db/open-test-database.js';
import type { DatabaseClient } from '../src/db/prisma.js';
import { resolveTestDatabaseUrl } from '../src/db/test-database.js';

/** La orden y su confirmación terminan en un byte nulo; `READ COMMITTED` no es una confirmación. */
const COMMIT = 'COMMIT\0';

/**
 * Cliente de la base de pruebas a través de un proxy local que corta la conexión en el primer
 * `COMMIT`. Es un corte de red real, no un error simulado.
 *
 * Con `reachesServer`, PostgreSQL recibe el `COMMIT` y lo responde, pero la respuesta no llega.
 * Sin él, se corta antes de que el servidor lo reciba. Para el cliente son indistinguibles.
 *
 * No evita ninguna protección: la dirección del proxy cumple las mismas reglas y la marca de la
 * base se comprueba a través de él.
 */
export async function openDatabaseLosingCommit(
  reachesServer: boolean,
): Promise<{ client: DatabaseClient; close: () => Promise<void> }> {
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
      committing ||= chunk.includes(COMMIT);

      if (committing && !reachesServer) {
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
    close: async () => {
      await client.$disconnect();
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

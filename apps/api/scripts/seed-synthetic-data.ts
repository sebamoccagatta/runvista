// Datos sintéticos para ensayos locales. Crea siempre los mismos usuarios, partidas, Pokémon,
// medallas y overlays (v1 y v2), con SQL parametrizado y solo las columnas del esquema de 277d0b2.
// Las sesiones son la excepción: token nuevo y fechas reales, para que no nazcan vencidas.
// El vaciado y las inserciones van en una sola transacción: si algo falla, queda lo que había.
//
// Solo escribe en una base de pruebas marcada como descartable (openTestDatabase). Borra el
// contenido de las tablas de la aplicación antes de insertar, así que nunca debe apuntar a otra cosa.
// Los datos se crean con SQL y no con los modelos de Prisma: un cliente generado con un esquema
// más nuevo no funciona sobre el esquema anterior.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createDefaultOverlayLayout, upgradeLayout } from '@runvista/overlay-engine';
import { isGameBadgeKey } from '@runvista/pokemon/badges';
import { isPokemonSpeciesId } from '@runvista/pokemon/species';

import { openTestDatabase } from '../src/db/open-test-database.js';
import type { DatabaseClient } from '../src/db/prisma.js';
import { generateSession, SESSION_DURATION_MS } from '../src/modules/auth/auth.session.js';
import {
  publishedTeamSchema,
  type PublishedPokemon,
} from '../src/modules/run-pokemon/run-pokemon-publication.schemas.js';
import { hashOverlayToken } from '../src/modules/run-overlays/overlay-token.js';

const NOW = new Date('2026-12-27T12:00:00.000Z');
const migrationsDir = fileURLToPath(new URL('../prisma/migrations', import.meta.url));

// Identificadores fijos: el mismo dato siempre tiene el mismo id.
function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

// Token de OBS de 64 caracteres hexadecimales, fijo y sin relación con ningún enlace real.
function overlayToken(n: number): string {
  const hex = n.toString(16);
  return 'b'.repeat(64 - hex.length) + hex;
}

const OWNER = uuid(1);
const COLLABORATOR = uuid(2);
const STRANGER = uuid(3);

const RUN_KANTO = uuid(101);
const RUN_JOHTO = uuid(102);
const RUN_ABANDONED = uuid(103);
const RUN_ALOLA = uuid(104);
const RUN_DRAFT = uuid(105);

function assertKnownData(pokemon: readonly SyntheticPokemon[]): void {
  for (const member of pokemon) {
    if (!isPokemonSpeciesId(member.speciesId)) {
      throw new Error(`Unknown species in synthetic data: ${member.speciesId}`);
    }
  }
}

interface SyntheticPokemon {
  id: string;
  speciesId: number;
  nickname: string | null;
  level: number | null;
  isShiny: boolean;
  pokeBall: string | null;
  heldItem: string | null;
  status: 'TEAM' | 'BOX' | 'FAINTED';
  teamSlot: number | null;
}

let pokemonSequence = 0;

function pokemon(
  runId: string,
  speciesId: number,
  status: SyntheticPokemon['status'],
  options: Partial<Omit<SyntheticPokemon, 'id' | 'speciesId' | 'status'>> = {},
): SyntheticPokemon & { runId: string } {
  pokemonSequence += 1;

  return {
    runId,
    id: uuid(1000 + pokemonSequence),
    speciesId,
    status,
    nickname: options.nickname ?? null,
    level: options.level ?? null,
    isShiny: options.isShiny ?? false,
    pokeBall: options.pokeBall ?? null,
    heldItem: options.heldItem ?? null,
    teamSlot: options.teamSlot ?? null,
  };
}

const KANTO_TEAM = [
  pokemon(RUN_KANTO, 25, 'TEAM', {
    level: 20,
    pokeBall: 'poke-ball',
    heldItem: 'leftovers',
    teamSlot: 1,
  }),
  pokemon(RUN_KANTO, 6, 'TEAM', {
    nickname: 'Brasa',
    level: 36,
    pokeBall: 'great-ball',
    teamSlot: 2,
  }),
  pokemon(RUN_KANTO, 1, 'TEAM', { level: 5, teamSlot: 3 }),
  pokemon(RUN_KANTO, 7, 'TEAM', { level: 16, isShiny: true, pokeBall: 'ultra-ball', teamSlot: 4 }),
  pokemon(RUN_KANTO, 94, 'TEAM', { nickname: 'Sombra', level: 45, teamSlot: 5 }),
  pokemon(RUN_KANTO, 143, 'TEAM', { teamSlot: 6 }),
  pokemon(RUN_KANTO, 133, 'BOX', { level: 30 }),
  pokemon(RUN_KANTO, 25, 'BOX', { level: 12 }),
  pokemon(RUN_KANTO, 19, 'FAINTED', { nickname: 'Caído', level: 10 }),
];

const JOHTO_POKEMON = [
  pokemon(RUN_JOHTO, 155, 'TEAM', { level: 40, pokeBall: 'poke-ball', teamSlot: 1 }),
  pokemon(RUN_JOHTO, 158, 'FAINTED', { level: 22 }),
  pokemon(RUN_JOHTO, 152, 'BOX', { level: 3 }),
];

const ALOLA_POKEMON = [pokemon(RUN_ALOLA, 25, 'TEAM', { level: 12, teamSlot: 1 })];
const ABANDONED_POKEMON = [pokemon(RUN_ABANDONED, 1, 'BOX', { level: 7 })];

const ALL_POKEMON = [...KANTO_TEAM, ...JOHTO_POKEMON, ...ALOLA_POKEMON, ...ABANDONED_POKEMON];
assertKnownData(ALL_POKEMON);

function teamSnapshot(members: readonly SyntheticPokemon[]): PublishedPokemon[] {
  const team = members
    .filter((member) => member.status === 'TEAM')
    .map((member) => ({
      speciesId: member.speciesId,
      pokemonId: null,
      nickname: member.nickname,
      level: member.level,
      isShiny: member.isShiny,
      pokeBall: member.pokeBall,
      heldItem: member.heldItem,
      teamSlot: member.teamSlot as number,
    }));

  // El mismo criterio que la publicación real: si no pasa el esquema, la semilla no se escribe.
  return publishedTeamSchema.parse(team);
}

const TOKEN_KANTO_V2 = overlayToken(1);
const TOKEN_KANTO_V1 = overlayToken(2);
const TOKEN_ALOLA = overlayToken(3);

// Un enlace de la versión anterior: solo está guardado su hash.
const TOKEN_JOHTO_LEGACY = overlayToken(4);

type TransactionClient = Parameters<Parameters<DatabaseClient['$transaction']>[0]>[0];

async function countMigrations(
  prisma: DatabaseClient,
): Promise<{ applied: number; folders: number }> {
  const [row] = await prisma.$queryRaw<[{ n: number }]>`
    SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE finished_at IS NOT NULL
  `;

  const folders = readdirSync(migrationsDir, { withFileTypes: true }).filter((entry) =>
    entry.isDirectory(),
  ).length;

  return { applied: row?.n ?? 0, folders };
}

async function resetApplicationTables(tx: TransactionClient): Promise<void> {
  // Lista fija de tablas de la aplicación: nunca viene de la entrada del usuario.
  await tx.$executeRawUnsafe(
    'TRUNCATE TABLE "Session", "RunInvitation", "RunParticipant", "RunBadge", "RunPublishedTeam", "RunOverlay", "RunPokemon", "RunConfiguration", "Run", "User" RESTART IDENTITY CASCADE',
  );
}

async function main(): Promise<void> {
  const prisma = await openTestDatabase();

  try {
    const migrations = await countMigrations(prisma);

    if (migrations.applied !== migrations.folders) {
      throw new Error(
        `Hay ${migrations.applied} migraciones aplicadas de ${migrations.folders}. Aplicá todas antes de sembrar.`,
      );
    }

    const sessionTokens = await prisma.$transaction(
      async (tx) => {
        await resetApplicationTables(tx);

        await tx.$executeRaw`
        INSERT INTO "User" ("id", "displayName", "twitchId", "createdAt", "updatedAt") VALUES
          (${OWNER}::uuid, 'Dueño sintético', 'synthetic-owner', ${NOW}, ${NOW}),
          (${COLLABORATOR}::uuid, 'Colaborador sintético', 'synthetic-collaborator', ${NOW}, ${NOW}),
          (${STRANGER}::uuid, 'Persona sin acceso', NULL, ${NOW}, ${NOW})
      `;

        const runs = [
          {
            id: RUN_KANTO,
            ownerId: OWNER,
            title: 'Ruta de Kanto',
            description: 'Partida principal con equipo, caja, cementerio y medallas.',
            status: 'ACTIVE',
          },
          {
            id: RUN_JOHTO,
            ownerId: OWNER,
            title: 'Johto completa',
            description: 'Partida finalizada, con un enlace de la versión anterior.',
            status: 'COMPLETED',
          },
          {
            id: RUN_ABANDONED,
            ownerId: OWNER,
            title: 'Abandonada sin configurar',
            description: null,
            status: 'ABANDONED',
          },
          {
            id: RUN_ALOLA,
            ownerId: COLLABORATOR,
            title: 'Alola de otra persona',
            description: 'Partida del colaborador: el dueño es otra persona.',
            status: 'PAUSED',
          },
          {
            id: RUN_DRAFT,
            ownerId: OWNER,
            title: 'Borrador vacío',
            description: null,
            status: 'DRAFT',
          },
        ];

        for (const run of runs) {
          await tx.$executeRaw`
          INSERT INTO "Run" ("id", "title", "description", "status", "ownerId", "createdAt", "updatedAt")
          VALUES (${run.id}::uuid, ${run.title}, ${run.description}, ${run.status}::"RunStatus", ${run.ownerId}::uuid, ${NOW}, ${NOW})
        `;

          await tx.$executeRaw`
          INSERT INTO "RunParticipant" ("id", "runId", "userId", "role", "joinedAt")
          VALUES (${uuid(200 + runs.indexOf(run))}::uuid, ${run.id}::uuid, ${run.ownerId}::uuid, 'OWNER'::"ParticipantRole", ${NOW})
        `;
        }

        await tx.$executeRaw`
        INSERT INTO "RunParticipant" ("id", "runId", "userId", "role", "joinedAt")
        VALUES (${uuid(300)}::uuid, ${RUN_KANTO}::uuid, ${COLLABORATOR}::uuid, 'PLAYER'::"ParticipantRole", ${NOW})
      `;

        await tx.$executeRaw`
        INSERT INTO "RunConfiguration" ("runId", "gameId", "challengeType", "levelCapIncrease", "createdAt", "updatedAt") VALUES
          (${RUN_KANTO}::uuid, 'red', 'NORMAL'::"ChallengeType", 10, ${NOW}, ${NOW}),
          (${RUN_JOHTO}::uuid, 'gold', 'NUZLOCKE'::"ChallengeType", 0, ${NOW}, ${NOW}),
          (${RUN_ALOLA}::uuid, 'sun', 'NORMAL'::"ChallengeType", 0, ${NOW}, ${NOW})
      `;

        for (const member of ALL_POKEMON) {
          await tx.$executeRaw`
          INSERT INTO "RunPokemon" ("id", "runId", "speciesId", "pokemonId", "nickname", "level", "isShiny", "pokeBall", "heldItem", "status", "teamSlot", "createdAt", "updatedAt")
          VALUES (${member.id}::uuid, ${member.runId}::uuid, ${member.speciesId}, NULL, ${member.nickname}, ${member.level}, ${member.isShiny}, ${member.pokeBall}, ${member.heldItem}, ${member.status}::"RunPokemonStatus", ${member.teamSlot}, ${NOW}, ${NOW})
        `;
        }

        for (const badgeKey of ['kanto-boulder', 'kanto-cascade']) {
          if (!isGameBadgeKey('red', badgeKey)) {
            throw new Error(`Unknown badge in synthetic data: ${badgeKey}`);
          }

          await tx.$executeRaw`
          INSERT INTO "RunBadge" ("id", "runId", "badgeKey", "obtainedAt")
          VALUES (${uuid(400 + (badgeKey === 'kanto-boulder' ? 1 : 2))}::uuid, ${RUN_KANTO}::uuid, ${badgeKey}, ${NOW})
        `;
        }

        const overlays = [
          {
            id: uuid(500),
            runId: RUN_KANTO,
            name: 'Principal',
            layout: createDefaultOverlayLayout(),
            obsPublicId: TOKEN_KANTO_V2,
            obsTokenHash: null,
          },
          {
            id: uuid(501),
            runId: RUN_KANTO,
            name: 'Legado v1',
            layout: v1Layout(),
            obsPublicId: TOKEN_KANTO_V1,
            obsTokenHash: null,
          },
          {
            id: uuid(502),
            runId: RUN_JOHTO,
            name: 'Enlace anterior',
            layout: createDefaultOverlayLayout(),
            obsPublicId: null,
            obsTokenHash: hashOverlayToken(TOKEN_JOHTO_LEGACY),
          },
          {
            id: uuid(503),
            runId: RUN_ALOLA,
            name: 'Sin enlace',
            layout: createDefaultOverlayLayout(),
            obsPublicId: null,
            obsTokenHash: null,
          },
          {
            id: uuid(504),
            runId: RUN_ALOLA,
            name: 'Con enlace',
            layout: createDefaultOverlayLayout(),
            obsPublicId: TOKEN_ALOLA,
            obsTokenHash: null,
          },
        ];

        for (const overlay of overlays) {
          if (upgradeLayout(overlay.layout) === null) {
            throw new Error(`Invalid synthetic layout: ${overlay.name}`);
          }

          await tx.$executeRaw`
          INSERT INTO "RunOverlay" ("id", "runId", "name", "layout", "obsPublicId", "obsTokenHash", "createdAt", "updatedAt")
          VALUES (${overlay.id}::uuid, ${overlay.runId}::uuid, ${overlay.name}, ${JSON.stringify(overlay.layout)}::jsonb, ${overlay.obsPublicId}, ${overlay.obsTokenHash}, ${NOW}, ${NOW})
        `;
        }

        const kantoTeam = teamSnapshot(KANTO_TEAM);
        const alolaTeam = teamSnapshot(ALOLA_POKEMON);

        await tx.$executeRaw`
        INSERT INTO "RunPublishedTeam" ("runId", "team", "version", "publishedAt") VALUES
          (${RUN_KANTO}::uuid, ${JSON.stringify(kantoTeam)}::jsonb, 2, ${NOW}),
          (${RUN_ALOLA}::uuid, ${JSON.stringify(alolaTeam)}::jsonb, 3, ${NOW})
      `;

        // Sesiones de ambas cuentas, para probar permisos con dos navegadores. Los tokens son locales
        // y se imprimen solo en esta terminal; la base guarda únicamente el hash.
        const sessions = [
          { id: uuid(600), userId: OWNER, label: 'dueño' },
          { id: uuid(601), userId: COLLABORATOR, label: 'colaborador' },
        ];

        // Fecha real de ejecución, a diferencia del resto de los datos: una sesión fechada en NOW
        // vencería una semana después de NOW sin importar cuándo se corra el script.
        const sessionCreatedAt = new Date();
        const tokens: string[] = [];

        for (const session of sessions) {
          const generated = generateSession(sessionCreatedAt);

          await tx.$executeRaw`
          INSERT INTO "Session" ("id", "userId", "tokenHash", "expiresAt", "createdAt")
          VALUES (${session.id}::uuid, ${session.userId}::uuid, ${generated.tokenHash}, ${generated.expiresAt}, ${sessionCreatedAt})
        `;

          tokens.push(`Sesión sintética de ${session.label}: ${generated.token}`);
        }

        // Se comprueba lo que quedó guardado. Si no cumple, se revierte la siembra completa.
        const [valid] = await tx.$queryRaw<[{ n: number }]>`
        SELECT count(*)::int AS n FROM "Session"
        WHERE "expiresAt" >= "createdAt" + ${SESSION_DURATION_MS} * interval '1 millisecond'
      `;

        if (valid?.n !== sessions.length) {
          throw new Error('Las sesiones sintéticas no duran siete días');
        }

        return tokens;
      },
      { timeout: 60_000 },
    );

    // Los tokens se imprimen recién con la transacción confirmada.
    for (const line of sessionTokens) {
      console.log(line);
    }

    const counts = await prisma.$queryRaw<{ table: string; n: number }[]>`
      SELECT 'User' AS "table", count(*)::int AS n FROM "User"
      UNION ALL SELECT 'Run', count(*)::int FROM "Run"
      UNION ALL SELECT 'RunPokemon', count(*)::int FROM "RunPokemon"
      UNION ALL SELECT 'RunOverlay', count(*)::int FROM "RunOverlay"
      UNION ALL SELECT 'RunBadge', count(*)::int FROM "RunBadge"
      UNION ALL SELECT 'RunPublishedTeam', count(*)::int FROM "RunPublishedTeam"
    `;

    console.log('\nDatos sintéticos cargados:');
    for (const row of counts) {
      console.log(`  ${row.table}: ${row.n}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

function v1Layout() {
  return {
    version: 1,
    canvas: { width: 1920, height: 1080 },
    elements: Array.from({ length: 6 }, (_, index) => ({
      slot: index + 1,
      x: 120 + index * 280,
      y: 820,
      width: 220,
      height: 190,
      visible: true,
      showNickname: true,
      showSpecies: false,
      showLevel: true,
    })),
  };
}

main().catch((error: unknown) => {
  console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

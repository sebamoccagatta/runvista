-- Base de datos del MVP Pokémon. Solo agrega: ninguna columna, tabla ni enum existente cambia,
-- y PostgreSQL no reescribe las filas actuales. Las restricciones van en la migración siguiente.

-- AlterTable
ALTER TABLE "Run" ADD COLUMN     "failedEncounters" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "finishedAt" TIMESTAMP(3),
ADD COLUMN     "historyComplete" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "objectives" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "outcome" VARCHAR(20);

-- AlterTable
ALTER TABLE "RunConfiguration" ADD COLUMN     "rules" JSONB;

-- AlterTable
ALTER TABLE "RunPokemon" ADD COLUMN     "locationKey" VARCHAR(80),
ADD COLUMN     "locationName" VARCHAR(80),
ADD COLUMN     "obtainMethod" VARCHAR(20),
ADD COLUMN     "originSpeciesId" INTEGER;

-- AlterTable
ALTER TABLE "RunOverlay" ADD COLUMN     "designVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "widgets" JSONB;

-- CreateTable
CREATE TABLE "RunLeagueVictory" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "memberKey" VARCHAR(60) NOT NULL,
    "defeatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RunLeagueVictory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RunEvent" (
    "id" UUID NOT NULL,
    -- IDENTITY en lugar de BIGSERIAL: insertar no requiere permisos sobre la secuencia y
    -- nadie puede elegir ni modificar el valor. CACHE 1 (el valor por defecto) es necesario
    -- para que el orden de la secuencia sea el orden real entre conexiones.
    "sequence" BIGINT GENERATED ALWAYS AS IDENTITY (CACHE 1),
    "runId" UUID NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" UUID,
    "pokemonId" UUID,
    "parentId" UUID,
    "data" JSONB NOT NULL DEFAULT '{}',
    "voidedAt" TIMESTAMP(3),
    "voidedById" UUID,

    CONSTRAINT "RunEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RunLeagueVictory_runId_memberKey_key" ON "RunLeagueVictory"("runId", "memberKey");

-- CreateIndex
CREATE UNIQUE INDEX "RunPokemon_runId_id_key" ON "RunPokemon"("runId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RunEvent_runId_id_key" ON "RunEvent"("runId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RunEvent_sequence_key" ON "RunEvent"("sequence");

-- CreateIndex
CREATE INDEX "RunEvent_runId_sequence_idx" ON "RunEvent"("runId", "sequence" DESC);

-- CreateIndex
CREATE INDEX "RunEvent_runId_type_sequence_idx" ON "RunEvent"("runId", "type", "sequence" DESC);

-- CreateIndex
CREATE INDEX "RunEvent_pokemonId_sequence_idx" ON "RunEvent"("pokemonId", "sequence" DESC);

-- CreateIndex
CREATE INDEX "RunEvent_parentId_idx" ON "RunEvent"("parentId");

-- AddForeignKey
ALTER TABLE "RunLeagueVictory" ADD CONSTRAINT "RunLeagueVictory_runId_fkey" FOREIGN KEY ("runId") REFERENCES "Run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RunEvent" ADD CONSTRAINT "RunEvent_runId_fkey" FOREIGN KEY ("runId") REFERENCES "Run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RunEvent" ADD CONSTRAINT "RunEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
-- Las claves con "runId" impiden apuntar a un Pokémon o a un hecho de otra partida. SET NULL
-- alcanza solo a "pokemonId": sin esa lista también vaciaría "runId", que es obligatorio. Prisma
-- no puede expresarla ni la detecta como diferencia; la comprueba tests/mvp-schema.ts.
ALTER TABLE "RunEvent" ADD CONSTRAINT "RunEvent_runId_pokemonId_fkey" FOREIGN KEY ("runId", "pokemonId") REFERENCES "RunPokemon"("runId", "id") ON DELETE SET NULL ("pokemonId") ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RunEvent" ADD CONSTRAINT "RunEvent_runId_parentId_fkey" FOREIGN KEY ("runId", "parentId") REFERENCES "RunEvent"("runId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RunEvent" ADD CONSTRAINT "RunEvent_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

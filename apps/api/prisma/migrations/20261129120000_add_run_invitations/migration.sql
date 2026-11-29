-- CreateTable
CREATE TABLE "RunInvitation" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "usedById" UUID,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RunInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RunInvitation_tokenHash_key" ON "RunInvitation"("tokenHash");

-- CreateIndex
CREATE INDEX "RunInvitation_runId_idx" ON "RunInvitation"("runId");

-- CreateIndex
CREATE INDEX "RunInvitation_expiresAt_idx" ON "RunInvitation"("expiresAt");

-- AddForeignKey
ALTER TABLE "RunInvitation" ADD CONSTRAINT "RunInvitation_runId_fkey" FOREIGN KEY ("runId") REFERENCES "Run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RunInvitation" ADD CONSTRAINT "RunInvitation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RunInvitation" ADD CONSTRAINT "RunInvitation_usedById_fkey" FOREIGN KEY ("usedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

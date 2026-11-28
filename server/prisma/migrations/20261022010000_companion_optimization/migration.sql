-- CreateTable
CREATE TABLE "WatchMetricSample" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "clientSampleId" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "value" REAL,
    "unit" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "measuredAt" DATETIME NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "segmentId" TEXT,
    CONSTRAINT "WatchMetricSample_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WatchSession" ("sessionId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CompanionPreferences" (
    "userId" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memoryEnabled" BOOLEAN NOT NULL DEFAULT true,
    "preferredName" TEXT NOT NULL DEFAULT '',
    "communicationNotes" TEXT NOT NULL DEFAULT '',
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CompanionPreferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_TrainingSession" (
    "rememberConversation" BOOLEAN NOT NULL DEFAULT true,
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" DATETIME,
    "metadataJson" TEXT,
    "metricsJson" TEXT,
    "previousConversationMemoryJson" TEXT,
    "nextGameRunSequence" INTEGER NOT NULL DEFAULT 1,
    "nextConversationSequence" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TrainingSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_TrainingSession" ("createdAt", "endedAt", "id", "metadataJson", "metricsJson", "nextConversationSequence", "nextGameRunSequence", "previousConversationMemoryJson", "startedAt", "status", "updatedAt", "userId") SELECT "createdAt", "endedAt", "id", "metadataJson", "metricsJson", "nextConversationSequence", "nextGameRunSequence", "previousConversationMemoryJson", "startedAt", "status", "updatedAt", "userId" FROM "TrainingSession";
DROP TABLE "TrainingSession";
ALTER TABLE "new_TrainingSession" RENAME TO "TrainingSession";
CREATE INDEX "TrainingSession_userId_startedAt_idx" ON "TrainingSession"("userId", "startedAt");
CREATE INDEX "TrainingSession_status_startedAt_idx" ON "TrainingSession"("status", "startedAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "WatchMetricSample_sessionId_metric_measuredAt_idx" ON "WatchMetricSample"("sessionId", "metric", "measuredAt");

-- CreateIndex
CREATE UNIQUE INDEX "WatchMetricSample_sessionId_clientSampleId_key" ON "WatchMetricSample"("sessionId", "clientSampleId");

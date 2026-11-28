-- CreateTable
CREATE TABLE "WatchPairing" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "userId" INTEGER,
    "deviceId" TEXT,
    CONSTRAINT "WatchPairing_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WatchDevice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "lastSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WatchDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WatchSession" (
    "sessionId" TEXT NOT NULL PRIMARY KEY,
    "deviceId" TEXT NOT NULL,
    "clientRequestId" TEXT NOT NULL,
    CONSTRAINT "WatchSession_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TrainingSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WatchSession_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "WatchDevice" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WatchHeartSample" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "clientSampleId" TEXT NOT NULL,
    "measuredAt" DATETIME NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL,
    "bpm" INTEGER,
    "wearState" TEXT NOT NULL,
    "activity" TEXT NOT NULL DEFAULT 'UNKNOWN',
    CONSTRAINT "WatchHeartSample_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WatchSession" ("sessionId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "WatchPairing_code_key" ON "WatchPairing"("code");

-- CreateIndex
CREATE UNIQUE INDEX "WatchPairing_secretHash_key" ON "WatchPairing"("secretHash");

-- CreateIndex
CREATE UNIQUE INDEX "WatchPairing_deviceId_key" ON "WatchPairing"("deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "WatchDevice_tokenHash_key" ON "WatchDevice"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "WatchSession_deviceId_clientRequestId_key" ON "WatchSession"("deviceId", "clientRequestId");

-- CreateIndex
CREATE INDEX "WatchHeartSample_sessionId_measuredAt_idx" ON "WatchHeartSample"("sessionId", "measuredAt");

-- CreateIndex
CREATE UNIQUE INDEX "WatchHeartSample_sessionId_clientSampleId_key" ON "WatchHeartSample"("sessionId", "clientSampleId");

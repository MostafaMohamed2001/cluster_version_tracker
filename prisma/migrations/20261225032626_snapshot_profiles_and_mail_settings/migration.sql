-- CreateTable
CREATE TABLE "SnapshotProfile" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "environmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "namespacePatterns" TEXT[] DEFAULT ARRAY['*']::TEXT[],
    "workloadPatterns" TEXT[] DEFAULT ARRAY['*']::TEXT[],
    "intervalMinutes" INTEGER,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "emailRecipients" TEXT,
    "nextRunAt" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "lastMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SnapshotProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailerSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "smtpHost" TEXT NOT NULL,
    "smtpPort" INTEGER NOT NULL DEFAULT 587,
    "secure" BOOLEAN NOT NULL DEFAULT false,
    "username" TEXT NOT NULL,
    "passwordEncrypted" TEXT NOT NULL,
    "fromAddress" TEXT NOT NULL,
    "defaultRecipients" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailerSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SnapshotProfile_name_key" ON "SnapshotProfile"("name");

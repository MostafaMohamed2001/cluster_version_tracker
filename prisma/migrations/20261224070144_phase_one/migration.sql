-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'VIEWER');

-- CreateEnum
CREATE TYPE "EnvironmentType" AS ENUM ('DEV', 'TEST', 'PROD');

-- CreateEnum
CREATE TYPE "Category" AS ENUM ('CORE', 'OBSERVABILITY', 'APPLICATIONS');

-- CreateEnum
CREATE TYPE "RunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'VIEWER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Environment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "EnvironmentType" NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL DEFAULT 22,
    "username" TEXT NOT NULL,
    "authType" TEXT NOT NULL DEFAULT 'ssh-key',
    "secretEncrypted" TEXT NOT NULL,
    "kubeconfigPath" TEXT NOT NULL,
    "releasePattern" TEXT,
    "releaseNamespace" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Environment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NamespaceRule" (
    "id" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "category" "Category" NOT NULL,
    "pattern" TEXT NOT NULL,
    "appName" TEXT,
    "latestOnly" BOOLEAN NOT NULL DEFAULT false,
    "ignored" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "NamespaceRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectionRun" (
    "id" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "status" "RunStatus" NOT NULL DEFAULT 'RUNNING',
    "error" TEXT,
    "kubernetesVersion" TEXT,
    "kubectlVersion" TEXT,
    "eksaVersion" TEXT,
    "nodeCount" INTEGER,

    CONSTRAINT "CollectionRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Component" (
    "id" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "namespace" TEXT NOT NULL,
    "category" "Category" NOT NULL,
    "app" TEXT NOT NULL,
    "workload" TEXT NOT NULL,
    "workloadKind" TEXT NOT NULL,
    "container" TEXT NOT NULL,
    "image" TEXT NOT NULL,
    "tag" TEXT,
    "digest" TEXT,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Component_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Environment_name_key" ON "Environment"("name");

-- CreateIndex
CREATE UNIQUE INDEX "NamespaceRule_environmentId_category_pattern_key" ON "NamespaceRule"("environmentId", "category", "pattern");

-- CreateIndex
CREATE INDEX "Component_environmentId_category_namespace_idx" ON "Component"("environmentId", "category", "namespace");

-- CreateIndex
CREATE UNIQUE INDEX "Component_environmentId_namespace_workloadKind_workload_con_key" ON "Component"("environmentId", "namespace", "workloadKind", "workload", "container");

-- AddForeignKey
ALTER TABLE "NamespaceRule" ADD CONSTRAINT "NamespaceRule_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "Environment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionRun" ADD CONSTRAINT "CollectionRun_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "Environment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Component" ADD CONSTRAINT "Component_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "Environment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

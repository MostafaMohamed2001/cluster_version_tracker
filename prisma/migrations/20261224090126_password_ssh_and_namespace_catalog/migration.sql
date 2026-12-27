/*
  Warnings:

  - You are about to drop the column `releaseNamespace` on the `Environment` table. All the data in the column will be lost.
  - You are about to drop the column `releasePattern` on the `Environment` table. All the data in the column will be lost.
  - You are about to drop the column `latestOnly` on the `NamespaceRule` table. All the data in the column will be lost.
  - Added the required column `hostKeyFingerprint` to the `Environment` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Environment" DROP COLUMN "releaseNamespace",
DROP COLUMN "releasePattern",
ADD COLUMN     "hostKeyFingerprint" TEXT NOT NULL,
ALTER COLUMN "authType" SET DEFAULT 'ssh-password';

-- AlterTable
ALTER TABLE "NamespaceRule" DROP COLUMN "latestOnly";

-- CreateTable
CREATE TABLE "Namespace" (
    "id" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "Category" NOT NULL,
    "createdAt" TIMESTAMP(3),
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Namespace_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Namespace_environmentId_category_name_idx" ON "Namespace"("environmentId", "category", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Namespace_environmentId_name_key" ON "Namespace"("environmentId", "name");

-- AddForeignKey
ALTER TABLE "Namespace" ADD CONSTRAINT "Namespace_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "Environment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

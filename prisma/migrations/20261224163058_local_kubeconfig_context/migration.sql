/*
  Warnings:

  - You are about to drop the column `authType` on the `Environment` table. All the data in the column will be lost.

*/
-- CreateEnum
CREATE TYPE "ConnectionMode" AS ENUM ('SSH_PASSWORD', 'LOCAL_KUBECONFIG');

-- AlterTable
ALTER TABLE "Environment" DROP COLUMN "authType",
ADD COLUMN     "connectionMode" "ConnectionMode" NOT NULL DEFAULT 'SSH_PASSWORD',
ADD COLUMN     "kubeContext" TEXT,
ALTER COLUMN "host" DROP NOT NULL,
ALTER COLUMN "username" DROP NOT NULL,
ALTER COLUMN "secretEncrypted" DROP NOT NULL,
ALTER COLUMN "kubeconfigPath" SET DEFAULT '~/.kube/config',
ALTER COLUMN "hostKeyFingerprint" DROP NOT NULL;

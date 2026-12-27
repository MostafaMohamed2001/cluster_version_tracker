-- AlterTable
ALTER TABLE "Component" ADD COLUMN     "podCount" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ComponentHistory" ADD COLUMN     "podCount" INTEGER NOT NULL DEFAULT 1;

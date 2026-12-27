-- CreateTable
CREATE TABLE "ComponentHistory" (
    "id" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "collectionRunId" TEXT NOT NULL,
    "namespace" TEXT NOT NULL,
    "app" TEXT NOT NULL,
    "workload" TEXT NOT NULL,
    "workloadKind" TEXT NOT NULL,
    "container" TEXT NOT NULL,
    "image" TEXT NOT NULL,
    "tag" TEXT,
    "digest" TEXT,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ComponentHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ComponentHistory_environmentId_namespace_workloadKind_workl_idx" ON "ComponentHistory"("environmentId", "namespace", "workloadKind", "workload", "collectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ComponentHistory_collectionRunId_namespace_workloadKind_wor_key" ON "ComponentHistory"("collectionRunId", "namespace", "workloadKind", "workload", "container");

-- AddForeignKey
ALTER TABLE "ComponentHistory" ADD CONSTRAINT "ComponentHistory_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "Environment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComponentHistory" ADD CONSTRAINT "ComponentHistory_collectionRunId_fkey" FOREIGN KEY ("collectionRunId") REFERENCES "CollectionRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Keep the currently collected versions as the first timeline snapshot.
INSERT INTO "ComponentHistory" (
    "id", "environmentId", "collectionRunId", "namespace", "app", "workload",
    "workloadKind", "container", "image", "tag", "digest", "collectedAt"
)
SELECT
    'baseline_' || component."id",
    component."environmentId",
    latest_run."id",
    component."namespace",
    component."app",
    component."workload",
    component."workloadKind",
    component."container",
    component."image",
    component."tag",
    component."digest",
    component."collectedAt"
FROM "Component" component
JOIN LATERAL (
    SELECT run."id"
    FROM "CollectionRun" run
    WHERE run."environmentId" = component."environmentId"
      AND run."status" = 'SUCCEEDED'
    ORDER BY run."finishedAt" DESC NULLS LAST, run."startedAt" DESC
    LIMIT 1
) latest_run ON TRUE;

INSERT INTO "AccessRole" ("id", "name", "description", "permissions", "isSystem", "createdAt", "updatedAt") VALUES
('system-viewer', 'Viewer', 'Read-only access to cluster inventory and reports.', ARRAY['overview:read', 'reports:export'], true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('system-operations', 'Operations', 'Run collections, manage snapshots, and export reports.', ARRAY['overview:read', 'reports:export', 'collection:run', 'snapshots:manage'], true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('system-infrastructure', 'Infrastructure', 'Manage environments, namespace rules, collections, snapshots, and reports.', ARRAY['overview:read', 'reports:export', 'collection:run', 'snapshots:manage', 'environment:manage', 'namespace-rules:manage'], true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

UPDATE "User"
SET "isSuperAdmin" = true, "accessRoleId" = NULL
WHERE "id" = (SELECT "id" FROM "User" ORDER BY "createdAt" ASC, "id" ASC LIMIT 1);

UPDATE "User"
SET "accessRoleId" = CASE WHEN "role" = 'ADMIN' THEN 'system-infrastructure' ELSE 'system-viewer' END
WHERE "isSuperAdmin" = false;

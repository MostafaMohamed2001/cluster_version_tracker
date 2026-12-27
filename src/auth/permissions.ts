import { SetMetadata } from '@nestjs/common';

export const PERMISSIONS_KEY = 'permissions';
export const Permissions = (...permissions: string[]) => SetMetadata(PERMISSIONS_KEY, permissions);

export const AVAILABLE_PERMISSIONS = [
  { key: 'overview:read', label: 'View environments, namespaces, workloads, and version history' },
  { key: 'reports:export', label: 'Export Excel reports and workload timelines' },
  { key: 'collection:run', label: 'Run cluster collections and refresh operations' },
  { key: 'snapshots:manage', label: 'Manage snapshots, schedules, comparisons, and email settings' },
  { key: 'environment:manage', label: 'Add, edit, test, archive, restore, and permanently delete environments' },
  { key: 'namespace-rules:manage', label: 'Manage namespace classification rules' },
  { key: 'users:manage', label: 'Manage users, roles, and permissions' },
] as const;

export type PermissionKey = (typeof AVAILABLE_PERMISSIONS)[number]['key'];

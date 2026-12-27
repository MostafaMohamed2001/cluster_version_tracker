import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.module';

@Injectable()
export class NamespaceSummaryService {
  constructor(private db: PrismaService) {}

  async list(environmentId?: string, category?: string, search?: string) {
    const activeEnvironmentIds = environmentId ? undefined : (await this.db.environment.findMany({ where: { deletedAt: null }, select: { id: true } })).map((environment) => environment.id);
    const nameFilter = search ? { contains: search, mode: 'insensitive' as const } : undefined;
    const namespaceWhere = {
      ...(environmentId ? { environmentId } : {}),
      ...(!environmentId ? { environmentId: { in: activeEnvironmentIds } } : {}),
      ...(category ? { category: category as never } : {}),
      ...(nameFilter ? { name: nameFilter } : {}),
    };
    const componentWhere = {
      ...(environmentId ? { environmentId } : {}),
      ...(!environmentId ? { environmentId: { in: activeEnvironmentIds } } : {}),
      ...(category ? { category: category as never } : {}),
      ...(nameFilter ? { namespace: nameFilter } : {}),
    };
    const [namespaces, workloadGroups] = await Promise.all([
      environmentId
        ? this.db.namespace.findMany({ where: namespaceWhere, orderBy: [{ category: 'asc' }, { name: 'asc' }] })
        : this.db.namespace.findMany({ where: namespaceWhere, include: { environment: { select: { id: true, name: true, type: true } } }, orderBy: [{ environment: { name: 'asc' } }, { category: 'asc' }, { name: 'asc' }] }),
      this.db.component.groupBy({ by: ['environmentId', 'namespace', 'workloadKind', 'workload'], where: componentWhere, _count: { _all: true } }),
    ]);
    const counts = new Map<string, { workloads: number; containers: number }>();
    for (const group of workloadGroups) {
      const key = `${group.environmentId}\0${group.namespace}`;
      const count = counts.get(key) ?? { workloads: 0, containers: 0 };
      count.workloads += 1; count.containers += group._count._all; counts.set(key, count);
    }
    return namespaces.map((namespace) => {
      const count = counts.get(`${namespace.environmentId}\0${namespace.name}`) ?? { workloads: 0, containers: 0 };
      return { ...namespace, workloadCount: count.workloads, containerCount: count.containers };
    });
  }
}

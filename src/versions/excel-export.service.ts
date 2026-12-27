import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { PrismaService } from '../prisma/prisma.module';
import { NamespaceSummaryService } from './namespace-summary.service';

@Injectable()
export class ExcelExportService {
  constructor(private db: PrismaService, private namespaceSummary: NamespaceSummaryService) {}

  async create(options: { environmentId?: string; environmentIds?: string[]; category?: string; search?: string; namespace?: string; namespacePatterns?: string[]; workloadPatterns?: string[]; profileName?: string; namespaceInventory?: boolean; generalOnly?: boolean; generalColumns?: string[] } = {}) {
    const environments = await this.db.environment.findMany({
      where: options.environmentId ? { id: options.environmentId } : options.environmentIds?.length ? { id: { in: options.environmentIds }, deletedAt: null } : { deletedAt: null },
      include: { runs: { orderBy: { startedAt: 'desc' }, take: 1 } },
      orderBy: { name: 'asc' },
    });
    const environmentIds = environments.map((environment) => environment.id);
    const componentWhere = {
      environmentId: { in: environmentIds },
      ...(options.category ? { category: options.category as never } : {}),
      ...(options.namespace ? { namespace: options.namespace } : {}),
      ...(options.search ? { OR: [
        { app: { contains: options.search, mode: 'insensitive' as const } },
        { workload: { contains: options.search, mode: 'insensitive' as const } },
        { container: { contains: options.search, mode: 'insensitive' as const } },
        { image: { contains: options.search, mode: 'insensitive' as const } },
        { namespace: { contains: options.search, mode: 'insensitive' as const } },
      ] } : {}),
    };
    const [namespaceRowsRaw, componentsRaw, allNamespaceCounts] = await Promise.all([
      this.namespaceSummary.list(options.environmentId, options.category, options.search).then((rows) => rows.filter((row) => environmentIds.includes(row.environmentId) && (!options.namespace || row.name === options.namespace))),
      this.db.component.findMany({ where: componentWhere, orderBy: [{ environmentId: 'asc' }, { namespace: 'asc' }, { app: 'asc' }, { workload: 'asc' }, { container: 'asc' }] }),
      this.db.namespace.groupBy({ by: ['environmentId'], where: { environmentId: { in: environmentIds } }, _count: { _all: true } }),
    ]);
    const namespaceRows = namespaceRowsRaw.filter((row) => this.matchesPatterns(options.namespacePatterns, row.name));
    const components = componentsRaw.filter((row) => this.matchesPatterns(options.namespacePatterns, row.namespace) && this.matchesWorkloadPatterns(options.workloadPatterns, row.namespace, row.workload));
    const environmentById = new Map(environments.map((environment) => [environment.id, environment]));
    const namespaceCountByEnvironment = new Map(allNamespaceCounts.map((entry) => [entry.environmentId, entry._count._all]));
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'EGX Version Tracker'; workbook.created = new Date();

    const general = workbook.addWorksheet('General');
    general.columns = [
      { header: 'Export scope', key: 'scope', width: 20 }, { header: 'Namespace', key: 'namespace', width: 34 },
      { header: 'Environment', key: 'environment', width: 25 }, { header: 'Type', key: 'type', width: 14 },
      { header: 'Connection', key: 'connection', width: 22 }, { header: 'Kubernetes context', key: 'context', width: 30 },
      { header: 'Last collection', key: 'collectedAt', width: 25 }, { header: 'Collection status', key: 'status', width: 18 },
      { header: 'Kubernetes version', key: 'kubernetes', width: 24 }, { header: 'kubectl version', key: 'kubectl', width: 22 },
      { header: 'EKS-A CLI version', key: 'eksa', width: 24 }, { header: 'Collector host OS', key: 'hostOs', width: 28 },
      { header: 'Node count', key: 'nodes', width: 14 }, { header: 'Node OS images', key: 'nodeOs', width: 48 }, { header: 'Namespace count', key: 'namespaces', width: 18 },
    ];
    const generalColumnKeys = new Set(general.columns.map((column) => String(column.key)));
    if (options.generalColumns?.length) {
      const selected = new Set(options.generalColumns.filter((key) => generalColumnKeys.has(key)));
      general.columns = general.columns.filter((column) => selected.has(String(column.key)));
    }
    for (const environment of environments) {
      const run = environment.runs[0];
      const nodeSummary = Array.isArray(run?.nodeSummary) ? run.nodeSummary as { osImage?: string | null }[] : [];
      const nodeOs = [...new Set(nodeSummary.map((node) => node.osImage).filter((value): value is string => Boolean(value)))].join(', ');
      general.addRow({ scope: options.profileName ? `PROFILE: ${options.profileName}` : options.namespace ? 'NAMESPACE' : options.environmentIds?.length ? 'SELECTED ENVIRONMENTS' : options.environmentId ? 'ENVIRONMENT' : 'ALL ENVIRONMENTS', namespace: options.namespace ?? (options.namespacePatterns?.length ? options.namespacePatterns.join(', ') : '(all namespaces)'), environment: environment.name, type: environment.type, connection: environment.connectionMode, context: environment.kubeContext || '(current context)', collectedAt: run?.finishedAt ?? run?.startedAt ?? null, status: run?.status ?? 'NOT RUN', kubernetes: run?.kubernetesVersion ?? null, kubectl: run?.kubectlVersion ?? null, eksa: run?.eksaVersion ?? null, hostOs: run?.hostOs ?? null, nodes: run?.nodeCount ?? null, nodeOs, namespaces: namespaceCountByEnvironment.get(environment.id) ?? 0 });
    }

    if (options.generalOnly) {
      general.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      general.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173B70' } };
      general.views = [{ state: 'frozen', ySplit: 1 }];
      general.autoFilter = { from: 'A1', to: `${general.getColumn(general.columnCount).letter}1` };
      workbook.views = [{ x: 0, y: 0, width: 16384, height: 9000, firstSheet: 0, activeTab: 0, visibility: 'visible' }];
      return workbook;
    }

    const namespaceSheet = workbook.addWorksheet('Namespaces');
    namespaceSheet.columns = [
      { header: 'Environment', key: 'environment', width: 25 }, { header: 'Type', key: 'type', width: 14 },
      { header: 'Namespace', key: 'namespace', width: 34 },
      { header: 'Workload count', key: 'workloads', width: 17 }, { header: 'Container count', key: 'containers', width: 18 },
      { header: 'Created in cluster', key: 'createdAt', width: 25 }, { header: 'Last discovered', key: 'collectedAt', width: 25 },
    ];
    for (const item of namespaceRows) {
      const environment = environmentById.get(item.environmentId);
      const matching = components.filter((component) => component.environmentId === item.environmentId && component.namespace === item.name);
      const workloadCount = new Set(matching.map((component) => `${component.workloadKind}\0${component.workload}`)).size;
      namespaceSheet.addRow({ environment: environment?.name, type: environment?.type, namespace: item.name, workloads: workloadCount, containers: matching.length, createdAt: item.createdAt, collectedAt: item.collectedAt });
    }

    const workloadSheet = workbook.addWorksheet('Workloads');
    workloadSheet.columns = [
      { header: 'Environment', key: 'environment', width: 25 }, { header: 'Environment type', key: 'environmentType', width: 18 },
      { header: 'Namespace', key: 'namespace', width: 34 },
      { header: 'Application', key: 'app', width: 30 }, { header: 'Workload kind', key: 'workloadKind', width: 18 },
      { header: 'Workload', key: 'workload', width: 32 }, { header: 'Container', key: 'container', width: 28 }, { header: 'Pod count', key: 'podCount', width: 14 },
      { header: 'Image', key: 'image', width: 60 }, { header: 'Tag', key: 'tag', width: 24 },
      { header: 'Digest', key: 'digest', width: 72 }, { header: 'Collected at', key: 'collectedAt', width: 25 },
    ];
    for (const component of components) {
      const environment = environmentById.get(component.environmentId);
      workloadSheet.addRow({ environment: environment?.name, environmentType: environment?.type, namespace: component.namespace, app: component.app, workloadKind: component.workloadKind, workload: component.workload, container: component.container, podCount: component.podCount, image: component.image, tag: component.tag, digest: component.digest, collectedAt: component.collectedAt });
    }
    const nodeSheet = workbook.addWorksheet('Nodes');
    nodeSheet.columns = [
      { header: 'Environment', key: 'environment', width: 25 }, { header: 'Node', key: 'name', width: 34 },
      { header: 'OS image', key: 'osImage', width: 48 }, { header: 'Architecture', key: 'architecture', width: 18 },
      { header: 'Kernel', key: 'kernelVersion', width: 30 }, { header: 'Kubelet', key: 'kubeletVersion', width: 22 },
      { header: 'Container runtime', key: 'containerRuntimeVersion', width: 34 },
    ];
    for (const environment of environments) {
      const run = environment.runs[0];
      const nodes = Array.isArray(run?.nodeSummary) ? run.nodeSummary as { name?: string; osImage?: string; architecture?: string; kernelVersion?: string; kubeletVersion?: string; containerRuntimeVersion?: string }[] : [];
      for (const node of nodes) nodeSheet.addRow({ environment: environment.name, ...node });
    }
    for (const sheet of [general, namespaceSheet, workloadSheet, nodeSheet]) {
      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173B70' } };
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      sheet.autoFilter = { from: 'A1', to: `${sheet.getColumn(sheet.columnCount).letter}1` };
    }
    workbook.views = [{ x: 0, y: 0, width: 16384, height: 9000, firstSheet: 0, activeTab: options.namespaceInventory ? 1 : options.namespace || options.profileName ? 2 : 0, visibility: 'visible' }];
    return workbook;
  }

  async createDisplayView(options: { environmentIds?: string[]; namespace?: string; namespaces?: string[]; resources?: { namespace: string; workloadKind: string; workload: string }[]; search?: string; columns: string[] }) {
    const columnDefinitions = [
      { key: 'environment', header: 'Environment', width: 26, value: (row: any) => row.environmentName },
      { key: 'environmentType', header: 'Environment type', width: 18, value: (row: any) => row.environmentType },
      { key: 'namespace', header: 'Namespace', width: 32, value: (row: any) => row.namespace },
      { key: 'workloadKind', header: 'Workload kind', width: 18, value: (row: any) => row.workloadKind },
      { key: 'workload', header: 'Workload', width: 34, value: (row: any) => row.app || row.workload },
      { key: 'container', header: 'Container', width: 28, value: (row: any) => row.container },
      { key: 'image', header: 'Image', width: 60, value: (row: any) => row.image },
      { key: 'tag', header: 'Tag', width: 24, value: (row: any) => row.tag },
      { key: 'digest', header: 'Digest', width: 70, value: (row: any) => row.digest },
      { key: 'podCount', header: 'Pods', width: 12, value: (row: any) => row.podCount ?? 1 },
      { key: 'collectedAt', header: 'Collected at', width: 25, value: (row: any) => row.collectedAt },
    ];
    const selectedColumns = columnDefinitions.filter((column) => options.columns.includes(column.key));
    if (!selectedColumns.length) throw new Error('Select at least one export column.');

    const environments = await this.db.environment.findMany({
      where: options.environmentIds?.length ? { id: { in: options.environmentIds }, deletedAt: null } : { deletedAt: null },
      select: { id: true, name: true, type: true },
    });
    const components = await this.db.component.findMany({
      where: { environmentId: { in: environments.map((environment) => environment.id) }, ...(options.namespace ? { namespace: options.namespace } : {}) },
      orderBy: [{ environmentId: 'asc' }, { namespace: 'asc' }, { app: 'asc' }, { workload: 'asc' }, { container: 'asc' }],
    });
    const environmentById = new Map(environments.map((environment) => [environment.id, environment]));
    const needle = options.search?.trim().toLowerCase();
    const rows = components.map((component) => {
      const environment = environmentById.get(component.environmentId);
      return { ...component, environmentName: environment?.name ?? '', environmentType: environment?.type ?? '' };
    }).filter((row) => (!options.namespaces?.length || options.namespaces.includes(row.namespace)) && (!options.resources?.length || options.resources.some((resource) => resource.namespace === row.namespace && resource.workloadKind === row.workloadKind && resource.workload === row.workload)) && (!needle || [row.environmentName, row.environmentType, row.namespace, row.app, row.workload, row.workloadKind, row.container, row.image, row.tag, row.digest].some((value) => String(value ?? '').toLowerCase().includes(needle))));

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'EGX Version Tracker'; workbook.created = new Date();
    const sheet = workbook.addWorksheet('Display view');
    sheet.columns = selectedColumns.map(({ key, header, width }) => ({ key, header, width }));
    for (const row of rows) sheet.addRow(Object.fromEntries(selectedColumns.map((column) => [column.key, column.value(row)])));
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173B70' } };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.autoFilter = { from: 'A1', to: `${sheet.getColumn(sheet.columnCount).letter}1` };
    return workbook;
  }

  async createConfiguredExport(options: { reportType: 'general' | 'inventory' | 'namespaces' | 'comparison'; environmentIds?: string[]; namespace?: string; namespaces?: string[]; resources?: { namespace: string; workloadKind: string; workload: string }[]; search?: string; columns?: string[]; generalColumns?: string[] }) {
    if (options.reportType === 'general') return this.create({ environmentIds: options.environmentIds, generalOnly: true, generalColumns: options.generalColumns });
    if (options.reportType === 'namespaces') return this.create({ environmentIds: options.environmentIds, namespace: options.namespace, search: options.search, namespaceInventory: true });
    if (options.reportType === 'comparison') return this.createComparison({ environmentIds: options.environmentIds ?? [], namespacePatterns: options.namespaces ?? [], workloadPatterns: (options.resources ?? []).map((item) => `${item.namespace}/${item.workload}`) });
    return this.createDisplayView({ environmentIds: options.environmentIds, namespace: options.namespace, namespaces: options.namespaces, resources: options.resources, search: options.search, columns: options.columns ?? [] });
  }

  async previewConfiguredExport(options: { environmentIds?: string[]; namespace?: string; namespaces?: string[]; resources?: { namespace: string; workloadKind: string; workload: string }[]; search?: string }) {
    const environments = await this.db.environment.findMany({ where: options.environmentIds?.length ? { id: { in: options.environmentIds }, deletedAt: null } : { deletedAt: null }, select: { id: true, name: true, runs: { select: { status: true }, orderBy: { startedAt: 'desc' }, take: 1 } } });
    const components = await this.db.component.findMany({ where: { environmentId: { in: environments.map((environment) => environment.id) }, ...(options.namespace ? { namespace: options.namespace } : {}) }, select: { environmentId: true, namespace: true, app: true, workload: true, workloadKind: true, container: true, image: true, tag: true, digest: true } });
    const needle = options.search?.trim().toLowerCase();
    const rows = components.filter((row) => (!options.namespaces?.length || options.namespaces.includes(row.namespace)) && (!options.resources?.length || options.resources.some((resource) => resource.namespace === row.namespace && resource.workloadKind === row.workloadKind && resource.workload === row.workload)) && (!needle || [row.namespace, row.app, row.workload, row.workloadKind, row.container, row.image, row.tag, row.digest].some((value) => String(value ?? '').toLowerCase().includes(needle))));
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.environmentId, (counts.get(row.environmentId) ?? 0) + 1);
    return { environments: environments.map((environment) => ({ id: environment.id, name: environment.name, status: environment.runs[0]?.status ?? 'NOT RUN', componentCount: counts.get(environment.id) ?? 0 })), environmentCount: environments.length, componentCount: rows.length, namespaceCount: new Set(rows.map((row) => `${row.environmentId}\0${row.namespace}`)).size, emptyEnvironments: environments.filter((environment) => !counts.has(environment.id)).map((environment) => environment.name) };
  }

  private matchesPatterns(patterns: string[] | undefined, value: string) {
    if (!patterns?.length || patterns.includes('*')) return true;
    return patterns.some((pattern) => {
      const escaped = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      return new RegExp(`^${escaped}$`, 'i').test(value);
    });
  }

  private matchesWorkloadPatterns(patterns: string[] | undefined, namespace: string, workload: string) {
    if (!patterns?.length || patterns.includes('*')) return true;
    return patterns.some((pattern) => {
      const separator = pattern.indexOf('/');
      return separator < 0
        ? this.matchesPatterns([pattern], workload)
        : this.matchesPatterns([pattern.slice(0, separator)], namespace) && this.matchesPatterns([pattern.slice(separator + 1)], workload);
    });
  }

  async createComponentTimeline(options: { environmentId: string; namespace: string; workloadKind: string; workload: string }) {
    const history = await this.db.componentHistory.findMany({
      where: { environmentId: options.environmentId, namespace: options.namespace, workloadKind: options.workloadKind, workload: options.workload },
      include: { collectionRun: { select: { status: true, kubernetesVersion: true, kubectlVersion: true } } },
      orderBy: [{ collectedAt: 'asc' }, { container: 'asc' }],
    });
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'EGX Version Tracker'; workbook.created = new Date();
    const sheet = workbook.addWorksheet('Timeline');
    sheet.columns = [
      { header: 'Collected at', key: 'collectedAt', width: 25 }, { header: 'Namespace', key: 'namespace', width: 34 },
      { header: 'Workload kind', key: 'workloadKind', width: 18 }, { header: 'Workload', key: 'workload', width: 34 },
      { header: 'Container', key: 'container', width: 28 }, { header: 'Pod count', key: 'podCount', width: 14 }, { header: 'Image', key: 'image', width: 60 },
      { header: 'Tag', key: 'tag', width: 24 }, { header: 'Digest', key: 'digest', width: 72 },
      { header: 'Collection status', key: 'status', width: 18 }, { header: 'Kubernetes version', key: 'kubernetesVersion', width: 24 },
      { header: 'kubectl version', key: 'kubectlVersion', width: 22 },
    ];
    for (const row of history) sheet.addRow({ collectedAt: row.collectedAt, namespace: row.namespace, workloadKind: row.workloadKind, workload: row.workload, container: row.container, podCount: row.podCount, image: row.image, tag: row.tag, digest: row.digest, status: row.collectionRun.status, kubernetesVersion: row.collectionRun.kubernetesVersion, kubectlVersion: row.collectionRun.kubectlVersion });
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173B70' } };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.autoFilter = { from: 'A1', to: `${sheet.getColumn(sheet.columnCount).letter}1` };
    return workbook;
  }

  async createComparison(options: { environmentIds: string[]; namespacePatterns: string[]; workloadPatterns: string[] }) {
    const environments = await this.db.environment.findMany({ where: options.environmentIds.length ? { id: { in: options.environmentIds }, deletedAt: null } : { deletedAt: null }, include: { runs: { orderBy: { startedAt: 'desc' }, take: 1 } }, orderBy: { name: 'asc' } });
    const components = await this.db.component.findMany({ where: { environmentId: { in: environments.map((environment) => environment.id) } } });
    const selected = components.filter((item) => this.matchesPatterns(options.namespacePatterns, item.namespace) && this.matchesWorkloadPatterns(options.workloadPatterns, item.namespace, item.workload));
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'EGX Version Tracker'; workbook.created = new Date();
    const overview = workbook.addWorksheet('Comparison');
    overview.columns = [
      { header: 'Environment', key: 'environment', width: 30 }, { header: 'Collection status', key: 'status', width: 18 },
      { header: 'Kubernetes version', key: 'kubernetesVersion', width: 22 }, { header: 'Last collection', key: 'collectedAt', width: 24 },
      { header: 'Node architectures', key: 'architectures', width: 32 }, { header: 'Node count', key: 'nodeCount', width: 14 },
      { header: 'Workloads', key: 'workloadCount', width: 14 }, { header: 'Pods', key: 'podCount', width: 12 },
      { header: 'Containers', key: 'containerCount', width: 14 }, { header: 'Architecture match', key: 'architectureMatch', width: 20 },
      { header: 'Workload set match', key: 'workloadMatch', width: 20 }, { header: 'Pod counts match', key: 'podMatch', width: 18 },
      { header: 'Compare readiness', key: 'readiness', width: 20 },
    ];
    const stats = new Map<string, { architectures: string[]; workloadPods: Map<string, number>; signatures: Set<string> }>();
    for (const environment of environments) {
      const items = selected.filter((item) => item.environmentId === environment.id);
      const run = environment.runs[0];
      const nodes = Array.isArray(run?.nodeSummary) ? run.nodeSummary as { architecture?: string | null }[] : [];
      const workloadPods = new Map<string, number>();
      for (const item of items) { const key = `${item.namespace}\0${item.workloadKind}\0${item.workload}`; workloadPods.set(key, Math.max(workloadPods.get(key) ?? 0, item.podCount)); }
      stats.set(environment.id, { architectures: [...new Set(nodes.map((node) => node.architecture).filter((value): value is string => Boolean(value)))].sort(), workloadPods, signatures: new Set(items.map((item) => `${item.namespace}\0${item.workloadKind}\0${item.workload}\0${item.container}`)) });
    }
    const baseline = stats.get(environments[0]?.id ?? '');
    for (const environment of environments) {
      const items = selected.filter((item) => item.environmentId === environment.id);
      const run = environment.runs[0]; const current = stats.get(environment.id)!;
      const architectureMatch = Boolean(baseline && baseline.architectures.join('|') === current.architectures.join('|'));
      const workloadMatch = Boolean(baseline && baseline.signatures.size === current.signatures.size && [...baseline.signatures].every((signature) => current.signatures.has(signature)));
      const podMatch = Boolean(baseline && baseline.workloadPods.size === current.workloadPods.size && [...baseline.workloadPods].every(([key, count]) => current.workloadPods.get(key) === count));
      const compatible = architectureMatch && workloadMatch && podMatch && current.signatures.size > 0;
      overview.addRow({ environment: environment.name, status: run?.status ?? 'NOT RUN', kubernetesVersion: run?.kubernetesVersion ?? 'Not collected', collectedAt: run?.finishedAt ?? run?.startedAt ?? null, architectures: current.architectures.join(', ') || 'Not collected', nodeCount: run?.nodeCount ?? 0, workloadCount: current.workloadPods.size, podCount: [...current.workloadPods.values()].reduce((sum, count) => sum + count, 0), containerCount: items.length, architectureMatch: architectureMatch ? 'MATCH' : 'DIFFERS', workloadMatch: workloadMatch ? 'MATCH' : 'DIFFERS', podMatch: podMatch ? 'MATCH' : 'DIFFERS', readiness: compatible ? 'READY' : 'REVIEW' });
    }
    const detail = workbook.addWorksheet('Versions');
    const fixedColumns = [
      { header: 'Namespace', key: 'namespace', width: 28 }, { header: 'Kind', key: 'kind', width: 16 },
      { header: 'Workload', key: 'workload', width: 32 }, { header: 'Container', key: 'container', width: 24 },
    ];
    detail.columns = [...fixedColumns, ...environments.flatMap((environment, index) => [
      { header: `${environment.name} / Image`, key: `image${index}`, width: 48 },
      { header: `${environment.name} / Tag`, key: `tag${index}`, width: 20 },
      { header: `${environment.name} / Pods`, key: `pods${index}`, width: 14 },
      { header: `${environment.name} / Digest`, key: `digest${index}`, width: 60 },
    ])];
    const bySignature = new Map<string, Map<string, (typeof selected)[number]>>();
    for (const item of selected) {
      const key = `${item.namespace}\0${item.workloadKind}\0${item.workload}\0${item.container}`;
      const values = bySignature.get(key) ?? new Map(); values.set(item.environmentId, item); bySignature.set(key, values);
    }
    for (const values of bySignature.values()) {
      const first = values.values().next().value;
      if (!first) continue;
      const row: Record<string, string | null> = { namespace: first.namespace, kind: first.workloadKind, workload: first.workload, container: first.container };
      environments.forEach((environment, index) => {
        const item = values.get(environment.id);
        row[`image${index}`] = item?.image ?? '—'; row[`tag${index}`] = item?.tag ?? '—'; row[`pods${index}`] = item ? String(item.podCount) : '—'; row[`digest${index}`] = item?.digest ?? '—';
      });
      detail.addRow(row);
    }
    for (const sheet of [overview, detail]) {
      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173B70' } };
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      sheet.autoFilter = { from: 'A1', to: `${sheet.getColumn(sheet.columnCount).letter}1` };
    }
    workbook.views = [{ x: 0, y: 0, width: 16384, height: 9000, firstSheet: 0, activeTab: 1, visibility: 'visible' }];
    return workbook;
  }
}

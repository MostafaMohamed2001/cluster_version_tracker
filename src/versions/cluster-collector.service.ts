import { Injectable, Logger } from '@nestjs/common';
import { ConnectionMode, Environment, Prisma } from '@prisma/client';
import { Client } from 'ssh2';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { tmpdir } from 'node:os';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PrismaService } from '../prisma/prisma.module';
import { CryptoService } from '../security/crypto.service';

const exec = promisify(execFile);
const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
type NamespaceItem = { metadata: { name: string; creationTimestamp?: string } };
type Workload = { kind: string; metadata: { name: string; namespace: string; labels?: Record<string, string> }; spec?: { template?: { spec?: { containers?: { name: string; image: string }[] } } }; status?: { readyReplicas?: number; replicas?: number; currentReplicas?: number; numberReady?: number; numberAvailable?: number; currentNumberScheduled?: number } };
type Pod = { kind: 'Pod'; metadata: { name: string; namespace: string; labels?: Record<string, string>; ownerReferences?: { kind: string; controller?: boolean }[] }; spec?: { containers?: { name: string; image: string }[] } };
type Rule = { category: 'CORE' | 'OBSERVABILITY' | 'APPLICATIONS'; pattern: string; appName: string | null };
type SnapshotFilter = { namespacePatterns?: string[]; workloadPatterns?: string[] };

@Injectable()
export class ClusterCollectorService {
  private logger = new Logger(ClusterCollectorService.name);
  constructor(private db: PrismaService, private crypto: CryptoService) {}

  private async remote(env: Environment, command: string, timeoutMs = 30000): Promise<string> {
    if (!env.host || !env.username || !env.hostKeyFingerprint) throw new Error('SSH connection settings are incomplete');
    const host = env.host; const username = env.username; const fingerprint = env.hostKeyFingerprint;
    const connection: Record<string, unknown> = { host, port: env.port, username, readyTimeout: 12000, hostHash: 'sha256', hostVerifier: (presented: string) => presented.toLowerCase() === fingerprint.toLowerCase() };
    if (env.connectionMode === ConnectionMode.SSH_PASSWORD) {
      if (!env.secretEncrypted) throw new Error('SSH password is missing');
      connection.password = this.crypto.decrypt(env.secretEncrypted);
    } else if (env.connectionMode === ConnectionMode.SSH_PRIVATE_KEY) {
      if (!env.connectionSecretEncrypted) throw new Error('SSH private key is missing');
      const secret = JSON.parse(this.crypto.decrypt(env.connectionSecretEncrypted)) as { privateKey?: string; passphrase?: string };
      if (!secret.privateKey) throw new Error('SSH private key is missing');
      connection.privateKey = secret.privateKey;
      if (secret.passphrase) connection.passphrase = secret.passphrase;
    } else if (env.connectionMode === ConnectionMode.SSH_AGENT) {
      if (!process.env.SSH_AUTH_SOCK) throw new Error('SSH agent is unavailable. Start an SSH agent and load a key first.');
      connection.agent = process.env.SSH_AUTH_SOCK;
    }
    return new Promise((resolve, reject) => {
      const client = new Client(); let settled = false; let stdout = ''; let stderr = '';
      const finish = (error?: Error, output?: string) => {
        if (settled) return; settled = true; clearTimeout(timer); client.end();
        if (error) reject(error); else resolve(output ?? '');
      };
      const timer = setTimeout(() => finish(new Error('SSH command timed out')), timeoutMs);
      client.on('ready', () => client.exec(command, { pty: false }, (error, stream) => {
        if (error) return finish(error);
        stream.on('data', (chunk: Buffer) => { stdout += chunk.toString(); if (stdout.length > 12 * 1024 * 1024) finish(new Error('SSH response exceeded size limit')); });
        stream.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); if (stderr.length > 4096) stderr = stderr.slice(-4096); });
        stream.on('close', (code: number | null) => code === 0 ? finish(undefined, stdout) : finish(new Error(stderr.trim() || `Remote command failed with status ${code}`)));
      }));
      client.on('error', () => finish(new Error('SSH connection failed. Check credentials, connectivity, and the pinned host fingerprint.')));
      client.connect(connection as never);
    });
  }

  private kubectlArgs(env: Environment, args: string[]) {
    const path = env.kubeconfigPath.replace(/^~(?=$|\/)/, homedir());
    return ['--kubeconfig', path, ...(env.kubeContext ? ['--context', env.kubeContext] : []), ...args, '-o', 'json'];
  }

  private async kubectl(env: Environment, args: string[], timeoutMs = 30000) {
    if (env.connectionMode === ConnectionMode.LOCAL_KUBECONFIG || this.isSsh(env.connectionMode)) {
      const argv = this.kubectlArgs(env, args);
      if (this.isSsh(env.connectionMode)) return JSON.parse(await this.remote(env, `kubectl ${argv.map(shellQuote).join(' ')}`, timeoutMs));
      const { stdout } = await exec('kubectl', argv, { timeout: timeoutMs, maxBuffer: 12 * 1024 * 1024 }); return JSON.parse(stdout);
    }
    const directory = await mkdtemp(join(tmpdir(), 'egx-kubeconfig-'));
    const path = join(directory, 'config');
    try {
      const content = await this.ephemeralKubeconfig(env);
      await writeFile(path, content, { mode: 0o600 });
      const contextArgs = env.connectionMode === ConnectionMode.KUBECONFIG_CONTENT ? (env.kubeContext ? ['--context', env.kubeContext] : []) : ['--context', 'selected'];
      const { stdout } = await exec('kubectl', ['--kubeconfig', path, ...contextArgs, ...args, '-o', 'json'], { timeout: timeoutMs, maxBuffer: 12 * 1024 * 1024 });
      return JSON.parse(stdout);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }

  private isSsh(mode: ConnectionMode) { return mode === ConnectionMode.SSH_PASSWORD || mode === ConnectionMode.SSH_PRIVATE_KEY || mode === ConnectionMode.SSH_AGENT; }

  private async ephemeralKubeconfig(env: Environment) {
    if (env.connectionMode === ConnectionMode.KUBECONFIG_CONTENT) {
      if (!env.connectionSecretEncrypted) throw new Error('Kubeconfig content is missing');
      const secret = JSON.parse(this.crypto.decrypt(env.connectionSecretEncrypted)) as { kubeconfigContent?: string };
      if (!secret.kubeconfigContent) throw new Error('Kubeconfig content is missing');
      return secret.kubeconfigContent;
    }
    let server: string; let ca: string; let user: Record<string, string>;
    if (env.connectionMode === ConnectionMode.IN_CLUSTER) {
      const host = process.env.KUBERNETES_SERVICE_HOST; const port = process.env.KUBERNETES_SERVICE_PORT_HTTPS || process.env.KUBERNETES_SERVICE_PORT || '443';
      if (!host) throw new Error('In-cluster connection is only available when the app runs inside Kubernetes.');
      const serviceAccountPath = '/var/run/secrets/kubernetes.io/serviceaccount';
      server = `https://${host}:${port}`; ca = (await readFile(join(serviceAccountPath, 'ca.crt'))).toString('base64');
      user = { token: (await readFile(join(serviceAccountPath, 'token'), 'utf8')).trim() };
    } else {
      if (!env.apiServer || !env.caCertificate || !env.connectionSecretEncrypted) throw new Error('Direct Kubernetes API connection settings are incomplete');
      server = env.apiServer;
      ca = Buffer.from(env.caCertificate).toString('base64');
      const secret = JSON.parse(this.crypto.decrypt(env.connectionSecretEncrypted)) as { bearerToken?: string; clientCertificate?: string; clientKey?: string };
      if (env.connectionMode === ConnectionMode.DIRECT_API_TOKEN) { if (!secret.bearerToken) throw new Error('Kubernetes bearer token is missing'); user = { token: secret.bearerToken }; }
      else { if (!secret.clientCertificate || !secret.clientKey) throw new Error('Kubernetes client certificate or key is missing'); user = { 'client-certificate-data': Buffer.from(secret.clientCertificate).toString('base64'), 'client-key-data': Buffer.from(secret.clientKey).toString('base64') }; }
    }
    return JSON.stringify({ apiVersion: 'v1', kind: 'Config', clusters: [{ name: 'selected', cluster: { server, 'certificate-authority-data': ca } }], users: [{ name: 'selected', user }], contexts: [{ name: 'selected', context: { cluster: 'selected', user: 'selected' } }], 'current-context': 'selected' });
  }

  async testConnection(env: Environment) {
    try {
      const [data, namespaces] = await Promise.all([this.kubectl(env, ['version'], 15000), this.kubectl(env, ['get', 'namespaces'], 15000)]);
      return { success: true, message: 'Cluster access verified', kubernetes: data.serverVersion?.gitVersion ?? 'available', namespaces: namespaces.items?.length ?? 0 };
    } catch (error) {
      this.logger.warn(`Connection check failed for environment ${env.id}`);
      return { success: false, message: error instanceof Error ? error.message : 'SSH or kubectl connection failed' };
    }
  }

  private matches(pattern: string, name: string) {
    const escaped = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp(`^${escaped}$`, 'i').test(name);
  }

  private matchesWorkload(pattern: string, namespace: string, workload: string) {
    const separator = pattern.indexOf('/');
    return separator < 0 ? this.matches(pattern, workload) : this.matches(pattern.slice(0, separator), namespace) && this.matches(pattern.slice(separator + 1), workload);
  }

  private classify(name: string, rules: Rule[]) {
    const matching = rules.filter((rule) => this.matches(rule.pattern, name)).sort((a, b) => b.pattern.replaceAll('*', '').length - a.pattern.replaceAll('*', '').length);
    if (matching[0]) return matching[0];
    const core = new Set(['kube-system', 'kube-public', 'kube-node-lease', 'local-path-storage', 'cattle-system', 'calico-system', 'cert-manager', 'istio-system']);
    if (core.has(name.toLowerCase()) || /^kube-/.test(name.toLowerCase())) return { category: 'CORE' as const, appName: null };
    if (/(observ|monitor|prometheus|grafana|logging|elastic|opentelemetry|jaeger|loki|fluent|tempo|metrics|alertmanager)/i.test(name)) return { category: 'OBSERVABILITY' as const, appName: null };
    return { category: 'APPLICATIONS' as const, appName: null };
  }

  async collect(env: Environment, options: { snapshotFilter?: SnapshotFilter } = {}) {
    const run = await this.db.collectionRun.create({ data: { environmentId: env.id } });
    try {
      const [versionRaw, nodesRaw, namespacesRaw, deploymentsRaw, statefulSetsRaw, daemonSetsRaw, podsRaw, eksaRaw, hostOsRaw] = await Promise.all([
        this.kubectl(env, ['version']),
        this.kubectl(env, ['get', 'nodes']),
        this.kubectl(env, ['get', 'namespaces']),
        this.kubectl(env, ['get', 'deployments', '--all-namespaces']),
        this.kubectl(env, ['get', 'statefulsets', '--all-namespaces']),
        this.kubectl(env, ['get', 'daemonsets', '--all-namespaces']),
        this.kubectl(env, ['get', 'pods', '--all-namespaces']),
        this.isSsh(env.connectionMode)
          ? this.remote(env, 'eksctl anywhere version', 12000).catch(() => '')
          : exec('eksctl', ['anywhere', 'version'], { timeout: 12000 }).then(({ stdout }) => stdout).catch(() => ''),
        this.isSsh(env.connectionMode)
          ? this.remote(env, 'uname -srm', 10000).catch(() => 'Unknown')
          : exec('uname', ['-srm'], { timeout: 5000 }).then(({ stdout }) => stdout.trim()).catch(() => 'Unknown'),
      ]);
      const version = versionRaw; const nodes = nodesRaw; const namespaceResult = namespacesRaw;
      const rules = await this.db.namespaceRule.findMany({ where: { environmentId: env.id } });
      const allNamespaces = namespaceResult.items as NamespaceItem[];
      const namespaceRows = allNamespaces.map((item) => {
        const match = this.classify(item.metadata.name, rules);
        return { environmentId: env.id, name: item.metadata.name, category: match.category, createdAt: item.metadata.creationTimestamp ? new Date(item.metadata.creationTimestamp) : null, collectedAt: new Date() };
      });
      const controllerWorkloads = [...deploymentsRaw.items, ...statefulSetsRaw.items, ...daemonSetsRaw.items] as Workload[];
      // Pod specs expose images for directly-created Pods. Pods owned by the
      // controllers above are omitted so Deployments/StatefulSets/DaemonSets
      // do not appear twice. Include Jobs and other owner types as Pods.
      const standalonePods = (podsRaw.items as Pod[]).filter((pod) => {
        const owner = pod.metadata.ownerReferences?.find((reference) => reference.controller)?.kind;
        return !owner || !['ReplicaSet', 'StatefulSet', 'DaemonSet'].includes(owner);
      });
      const workloads = [...controllerWorkloads, ...standalonePods.map((pod) => ({
        kind: 'Pod', metadata: pod.metadata, spec: { template: { spec: { containers: pod.spec?.containers ?? [] } } }, status: { readyReplicas: 1 },
      }))] as Workload[];
      const nodeSummary = (nodes.items as { metadata: { name: string }; status?: { nodeInfo?: { osImage?: string; architecture?: string; kernelVersion?: string; kubeletVersion?: string; containerRuntimeVersion?: string } } }[]).map((node) => ({
        name: node.metadata.name,
        osImage: node.status?.nodeInfo?.osImage ?? null,
        architecture: node.status?.nodeInfo?.architecture ?? null,
        kernelVersion: node.status?.nodeInfo?.kernelVersion ?? null,
        kubeletVersion: node.status?.nodeInfo?.kubeletVersion ?? null,
        containerRuntimeVersion: node.status?.nodeInfo?.containerRuntimeVersion ?? null,
      }));
      const data = workloads.flatMap((workload) => {
        const match = this.classify(workload.metadata.namespace, rules);
        const podCount = workload.kind === 'Pod'
          ? 1
          : workload.kind === 'DaemonSet'
            ? workload.status?.numberReady ?? workload.status?.numberAvailable ?? workload.status?.currentNumberScheduled ?? 0
            : workload.status?.readyReplicas ?? workload.status?.currentReplicas ?? workload.status?.replicas ?? 0;
        return (workload.spec?.template?.spec?.containers ?? []).map((container) => {
          const image = container.image; const lastAt = image.lastIndexOf('@'); const imageAndTag = lastAt >= 0 ? image.slice(0, lastAt) : image;
          const slash = imageAndTag.lastIndexOf('/'); const colon = imageAndTag.lastIndexOf(':');
          return { environmentId: env.id, namespace: workload.metadata.namespace, category: match.category, app: match.appName ?? workload.metadata.labels?.['app.kubernetes.io/name'] ?? workload.metadata.name, workload: workload.metadata.name, workloadKind: workload.kind, container: container.name, image, tag: colon > slash ? imageAndTag.slice(colon + 1) : 'latest', digest: lastAt >= 0 ? image.slice(lastAt + 1) : null, podCount, collectedAt: new Date() };
        });
      });
      const historyData = options.snapshotFilter ? data.filter((item) => {
        const namespaceMatches = !options.snapshotFilter?.namespacePatterns?.length || options.snapshotFilter.namespacePatterns.some((pattern) => this.matches(pattern, item.namespace));
        const workloadMatches = !options.snapshotFilter?.workloadPatterns?.length || options.snapshotFilter.workloadPatterns.some((pattern) => this.matchesWorkload(pattern, item.namespace, item.workload));
        return namespaceMatches && workloadMatches;
      }) : data;
      await this.db.$transaction(async (tx) => {
        await tx.namespace.deleteMany({ where: { environmentId: env.id } });
        if (namespaceRows.length) await tx.namespace.createMany({ data: namespaceRows });
        await tx.component.deleteMany({ where: { environmentId: env.id } });
        if (data.length) await tx.component.createMany({ data });
        if (historyData.length) await tx.componentHistory.createMany({ data: historyData.map(({ category: _category, ...component }) => ({ ...component, collectionRunId: run.id })) });
        await tx.collectionRun.update({ where: { id: run.id }, data: { status: 'SUCCEEDED', finishedAt: new Date(), kubernetesVersion: version.serverVersion?.gitVersion, kubectlVersion: version.clientVersion?.gitVersion, eksaVersion: eksaRaw.trim().slice(0, 200) || null, hostOs: hostOsRaw.trim().slice(0, 200) || 'Unknown', nodeCount: nodeSummary.length, nodeSummary: nodeSummary as Prisma.InputJsonArray } });
      });
      const counts = namespaceRows.reduce<Record<string, number>>((result, item) => { result[item.category] = (result[item.category] ?? 0) + 1; return result; }, {});
      const snapshotDetails = historyData.map((item) => ({ namespace: item.namespace, workloadKind: item.workloadKind, workload: item.workload, container: item.container, image: item.image, tag: item.tag, digest: item.digest, podCount: item.podCount }));
      return { runId: run.id, components: data.length, snapshotComponents: historyData.length, snapshotDetails, namespaces: allNamespaces.length, namespaceCounts: counts, collectedAt: new Date() };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Collection failed';
      await this.db.collectionRun.update({ where: { id: run.id }, data: { status: 'FAILED', finishedAt: new Date(), error: message.slice(0, 500) } });
      throw error;
    }
  }

  async reclassifyStored(environmentId: string) {
    const [rules, namespaces, components] = await Promise.all([
      this.db.namespaceRule.findMany({ where: { environmentId } }),
      this.db.namespace.findMany({ where: { environmentId }, select: { name: true, category: true } }),
      this.db.component.findMany({ where: { environmentId }, select: { id: true, namespace: true, category: true, app: true, workload: true } }),
    ]);
    await this.db.$transaction(async (tx) => {
      for (const namespace of namespaces) {
        const result = this.classify(namespace.name, rules);
        if (result.category !== namespace.category) await tx.namespace.updateMany({ where: { environmentId, name: namespace.name }, data: { category: result.category } });
      }
      for (const component of components) {
        const result = this.classify(component.namespace, rules);
        const matchingRule = rules.filter((rule) => rule.appName && this.matches(rule.pattern, component.namespace)).sort((a, b) => b.pattern.replaceAll('*', '').length - a.pattern.replaceAll('*', '').length)[0];
        const app = matchingRule?.appName ?? component.workload;
        if (result.category !== component.category || (matchingRule && app !== component.app)) await tx.component.update({ where: { id: component.id }, data: { category: result.category, ...(matchingRule ? { app } : {}) } });
      }
    });
  }
}

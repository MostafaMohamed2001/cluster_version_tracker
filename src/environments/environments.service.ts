import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConnectionMode } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { CryptoService } from '../security/crypto.service';
import { EnvironmentDto, NamespaceRuleDto } from './dto';
import { ClusterCollectorService } from '../versions/cluster-collector.service';

@Injectable()
export class EnvironmentsService {
  constructor(private db: PrismaService, private crypto: CryptoService, private collector: ClusterCollectorService) {}
  private safe<T extends { secretEncrypted: string | null; connectionSecretEncrypted: string | null }>(row: T) { const { secretEncrypted, connectionSecretEncrypted, ...safe } = row; return { ...safe, hasSavedCredential: Boolean(secretEncrypted || connectionSecretEncrypted) }; }
  async list() {
    const rows = await this.db.environment.findMany({ where: { deletedAt: null }, include: { namespaceRules: true, runs: { orderBy: { startedAt: 'desc' }, take: 1 } }, orderBy: { name: 'asc' } });
    return rows.map((row) => this.safe(row));
  }
  async listArchived() {
    const rows = await this.db.environment.findMany({ where: { deletedAt: { not: null } }, include: { namespaceRules: true, runs: { orderBy: { startedAt: 'desc' }, take: 1 } }, orderBy: { deletedAt: 'desc' } });
    return rows.map((row) => this.safe(row));
  }
  async refreshAll() {
    const environments = await this.db.environment.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' } });
    const results: { environmentId: string; name: string; success: boolean; result?: unknown; error?: string }[] = [];
    for (const environment of environments) {
      try { const result = await this.collector.collect(environment); results.push({ environmentId: environment.id, name: environment.name, success: true, result }); }
      catch (error) { results.push({ environmentId: environment.id, name: environment.name, success: false, error: error instanceof Error ? error.message : 'Collection failed' }); }
    }
    return { environments: environments.length, succeeded: results.filter((result) => result.success).length, failed: results.filter((result) => !result.success).length, results };
  }
  async create(dto: EnvironmentDto) {
    const mode = dto.connectionMode ?? ConnectionMode.SSH_PASSWORD;
    this.validateConnection(dto, mode);
    const { password, privateKey, passphrase, bearerToken, clientCertificate, clientKey, kubeconfigContent, hostKeyFingerprint, ...data } = dto;
    const connectionSecret = this.connectionSecret(dto, mode);
    const row = await this.db.environment.create({ data: {
      ...data, connectionMode: mode, port: dto.port ?? 22,
      host: this.isSsh(mode) ? dto.host : null,
      username: this.isSsh(mode) ? dto.username : null,
      secretEncrypted: mode === ConnectionMode.SSH_PASSWORD && password ? this.crypto.encrypt(password) : null,
      connectionSecretEncrypted: connectionSecret ? this.crypto.encrypt(JSON.stringify(connectionSecret)) : null,
      apiServer: mode === ConnectionMode.DIRECT_API_TOKEN || mode === ConnectionMode.DIRECT_API_CERT ? dto.apiServer?.trim() : null,
      caCertificate: mode === ConnectionMode.DIRECT_API_TOKEN || mode === ConnectionMode.DIRECT_API_CERT ? dto.caCertificate?.trim() : null,
      hostKeyFingerprint: this.isSsh(mode) ? this.normalizeFingerprint(hostKeyFingerprint!) : null,
      kubeconfigPath: dto.kubeconfigPath || '~/.kube/config',
      kubeContext: dto.kubeContext || null,
    } });
    return this.safe(row);
  }
  async update(id: string, dto: Partial<EnvironmentDto>) {
    const old = await this.db.environment.findUnique({ where: { id } }); if (!old) throw new NotFoundException('Environment not found');
    if (old.deletedAt) throw new BadRequestException('Restore this archived environment before editing it');
    const { password, privateKey, passphrase, bearerToken, clientCertificate, clientKey, kubeconfigContent, hostKeyFingerprint, ...rest } = dto;
    const mode = dto.connectionMode ?? old.connectionMode;
    const merged = { ...old, ...dto, password: password || undefined, privateKey: privateKey || undefined, bearerToken: bearerToken || undefined, clientCertificate: clientCertificate || undefined, clientKey: clientKey || undefined, kubeconfigContent: kubeconfigContent || undefined, hostKeyFingerprint: hostKeyFingerprint || old.hostKeyFingerprint || undefined } as EnvironmentDto;
    this.validateConnection(merged, mode, old);
    const connectionSecret = this.connectionSecret(merged, mode, old);
    const row = await this.db.environment.update({ where: { id }, data: {
      ...rest, connectionMode: mode,
      host: this.isSsh(mode) ? dto.host ?? old.host : null,
      username: this.isSsh(mode) ? dto.username ?? old.username : null,
      secretEncrypted: mode === ConnectionMode.SSH_PASSWORD ? (password ? this.crypto.encrypt(password) : old.secretEncrypted) : null,
      connectionSecretEncrypted: connectionSecret ? this.crypto.encrypt(JSON.stringify(connectionSecret)) : null,
      apiServer: mode === ConnectionMode.DIRECT_API_TOKEN || mode === ConnectionMode.DIRECT_API_CERT ? dto.apiServer ?? old.apiServer : null,
      caCertificate: mode === ConnectionMode.DIRECT_API_TOKEN || mode === ConnectionMode.DIRECT_API_CERT ? dto.caCertificate ?? old.caCertificate : null,
      hostKeyFingerprint: this.isSsh(mode) ? this.normalizeFingerprint(hostKeyFingerprint ?? old.hostKeyFingerprint!) : null,
      ...(dto.kubeconfigPath === '' ? { kubeconfigPath: '~/.kube/config' } : {}),
      ...(dto.kubeContext === '' ? { kubeContext: null } : {}),
    } }); return this.safe(row);
  }
  private isSsh(mode: ConnectionMode) { return mode === ConnectionMode.SSH_PASSWORD || mode === ConnectionMode.SSH_PRIVATE_KEY || mode === ConnectionMode.SSH_AGENT; }
  private validateConnection(dto: Partial<EnvironmentDto>, mode: ConnectionMode, old?: { secretEncrypted: string | null; connectionSecretEncrypted: string | null; hostKeyFingerprint: string | null; apiServer: string | null; caCertificate: string | null }) {
    const previousSecret = old?.connectionSecretEncrypted ? JSON.parse(this.crypto.decrypt(old.connectionSecretEncrypted)) as Record<string, string> : {};
    if (this.isSsh(mode) && (!dto.host?.trim() || !dto.username?.trim() || !(dto.hostKeyFingerprint || old?.hostKeyFingerprint))) throw new BadRequestException('SSH host, username, and verified host fingerprint are required.');
    if (mode === ConnectionMode.SSH_PASSWORD && !dto.password && !old?.secretEncrypted) throw new BadRequestException('Enter the SSH account password.');
    if (mode === ConnectionMode.SSH_PRIVATE_KEY && !dto.privateKey && !previousSecret.privateKey) throw new BadRequestException('Paste the SSH private key.');
    if (mode === ConnectionMode.KUBECONFIG_CONTENT && !dto.kubeconfigContent && !previousSecret.kubeconfigContent) throw new BadRequestException('Paste the kubeconfig content.');
    if (mode === ConnectionMode.DIRECT_API_TOKEN || mode === ConnectionMode.DIRECT_API_CERT) {
      const server = dto.apiServer || old?.apiServer;
      const ca = dto.caCertificate || old?.caCertificate;
      if (!server || !/^https:\/\//i.test(server)) throw new BadRequestException('Use the Kubernetes HTTPS API endpoint.');
      if (!ca) throw new BadRequestException('A certificate authority (CA) certificate is required.');
      if (mode === ConnectionMode.DIRECT_API_TOKEN && !dto.bearerToken && !previousSecret.bearerToken) throw new BadRequestException('Enter the Kubernetes bearer token.');
      if (mode === ConnectionMode.DIRECT_API_CERT && (!(dto.clientCertificate || previousSecret.clientCertificate) || !(dto.clientKey || previousSecret.clientKey))) throw new BadRequestException('Client certificate and private key are required.');
    }
  }
  private connectionSecret(dto: Partial<EnvironmentDto>, mode: ConnectionMode, old?: { connectionSecretEncrypted: string | null }) {
    const existing = old?.connectionSecretEncrypted ? JSON.parse(this.crypto.decrypt(old.connectionSecretEncrypted)) as Record<string, string> : {};
    if (mode === ConnectionMode.SSH_PRIVATE_KEY) return { privateKey: dto.privateKey || existing.privateKey, passphrase: dto.passphrase || existing.passphrase || '' };
    if (mode === ConnectionMode.KUBECONFIG_CONTENT) return { kubeconfigContent: dto.kubeconfigContent || existing.kubeconfigContent };
    if (mode === ConnectionMode.DIRECT_API_TOKEN) return { bearerToken: dto.bearerToken || existing.bearerToken };
    if (mode === ConnectionMode.DIRECT_API_CERT) return { clientCertificate: dto.clientCertificate || existing.clientCertificate, clientKey: dto.clientKey || existing.clientKey };
    return null;
  }
  private normalizeFingerprint(value: string) {
    const trimmed = value.trim();
    if (trimmed.startsWith('SHA256:')) {
      const digest = Buffer.from(trimmed.slice(7), 'base64').toString('hex');
      if (digest.length !== 64) throw new BadRequestException('Host fingerprint must be a valid SHA256 fingerprint');
      return digest;
    }
    const hex = trimmed.replaceAll(':', '').toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(hex)) throw new BadRequestException('Host fingerprint must be SHA256:... or 64 hexadecimal characters');
    return hex;
  }
  async remove(id: string) {
    const row = await this.db.environment.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Environment not found');
    if (row.deletedAt) return { archived: true, alreadyArchived: true };
    await this.db.environment.update({ where: { id }, data: { deletedAt: new Date() } });
    return { archived: true };
  }
  async restore(id: string) {
    const row = await this.db.environment.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Environment not found');
    if (!row.deletedAt) throw new BadRequestException('Environment is already active');
    await this.db.environment.update({ where: { id }, data: { deletedAt: null } });
    return { restored: true };
  }
  async permanentlyRemove(id: string) {
    const row = await this.db.environment.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Environment not found');
    if (!row.deletedAt) throw new BadRequestException('Archive the environment before permanently deleting it');
    await this.db.environment.delete({ where: { id } });
    return { deleted: true, permanent: true };
  }
  async rules(id: string) { await this.ensure(id); return this.db.namespaceRule.findMany({ where: { environmentId: id }, orderBy: [{ category: 'asc' }, { pattern: 'asc' }] }); }
  async addRule(id: string, dto: NamespaceRuleDto) { await this.ensureActive(id); const rule = await this.db.namespaceRule.create({ data: { environmentId: id, ...dto } }); await this.collector.reclassifyStored(id); return rule; }
  async deleteRule(id: string, ruleId: string) { await this.ensureActive(id); const rule = await this.db.namespaceRule.findFirst({ where: { id: ruleId, environmentId: id } }); if (!rule) throw new NotFoundException('Namespace rule not found'); await this.db.namespaceRule.delete({ where: { id: ruleId } }); await this.collector.reclassifyStored(id); return { deleted: true }; }
  async test(id: string) { const env = await this.ensureActive(id); return this.collector.testConnection(env); }
  async ensure(id: string) { const row = await this.db.environment.findUnique({ where: { id } }); if (!row) throw new NotFoundException('Environment not found'); return row; }
  async ensureActive(id: string) { const row = await this.ensure(id); if (row.deletedAt) throw new BadRequestException('Environment is archived. Restore it before collecting data.'); return row; }
}

import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { SnapshotProfile } from '@prisma/client';
import nodemailer from 'nodemailer';
import { PrismaService } from '../prisma/prisma.module';
import { CryptoService } from '../security/crypto.service';
import { EnvironmentsService } from '../environments/environments.service';
import { ClusterCollectorService } from './cluster-collector.service';

type ProfileInput = {
  name?: string;
  environmentIds?: string[];
  namespacePatterns?: string[];
  workloadPatterns?: string[];
  intervalMinutes?: number | null;
  enabled?: boolean;
  emailRecipients?: string | null;
};
type MailInput = { smtpHost: string; smtpPort: number; secure: boolean; username: string; password?: string; fromAddress: string; defaultRecipients?: string };

@Injectable()
export class SnapshotProfilesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SnapshotProfilesService.name);
  private timer?: ReturnType<typeof setInterval>;
  private ticking = false;

  constructor(private db: PrismaService, private crypto: CryptoService, private environments: EnvironmentsService, private collector: ClusterCollectorService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), 30_000);
    void this.tick();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  listProfiles() { return this.db.snapshotProfile.findMany({ orderBy: { name: 'asc' } }); }
  async getProfile(id: string) {
    const profile = await this.db.snapshotProfile.findUnique({ where: { id } });
    if (!profile) throw new BadRequestException('Snapshot profile not found');
    return profile;
  }
  async createProfile(input: ProfileInput) {
    const data = await this.profileData(input);
    return this.db.snapshotProfile.create({ data });
  }
  async updateProfile(id: string, input: ProfileInput) {
    const previous = await this.db.snapshotProfile.findUnique({ where: { id } });
    if (!previous) throw new BadRequestException('Snapshot profile not found');
    const data = await this.profileData(input, previous);
    return this.db.snapshotProfile.update({ where: { id }, data });
  }
  async deleteProfile(id: string) {
    await this.db.snapshotProfile.delete({ where: { id } });
    return { deleted: true };
  }

  private patterns(value: string[] | undefined, fallback: string[]) {
    return [...new Set((value ?? fallback).map((item) => item.trim()).filter(Boolean))];
  }
  private async profileData(input: ProfileInput, previous?: SnapshotProfile) {
    const name = input.name?.trim() ?? previous?.name;
    if (!name) throw new BadRequestException('Profile name is required');
    const environmentIds = input.environmentIds ?? previous?.environmentIds ?? [];
    if (environmentIds.length) {
      const found = await this.db.environment.count({ where: { id: { in: environmentIds }, deletedAt: null } });
      if (found !== new Set(environmentIds).size) throw new BadRequestException('One or more selected environments no longer exist');
    }
    const intervalMinutes = input.intervalMinutes === undefined ? previous?.intervalMinutes ?? null : input.intervalMinutes;
    if (intervalMinutes !== null && (!Number.isInteger(intervalMinutes) || intervalMinutes < 1 || intervalMinutes > 10080)) throw new BadRequestException('Snapshot interval must be between 1 and 10080 minutes');
    const enabled = input.enabled ?? previous?.enabled ?? false;
    const namespacePatterns = this.patterns(input.namespacePatterns, previous?.namespacePatterns ?? ['*']);
    const workloadPatterns = this.patterns(input.workloadPatterns, previous?.workloadPatterns ?? ['*']);
    return {
      name,
      environmentIds,
      namespacePatterns: namespacePatterns.length ? namespacePatterns : ['*'],
      workloadPatterns: workloadPatterns.length ? workloadPatterns : ['*'],
      intervalMinutes,
      enabled: enabled && intervalMinutes !== null,
      emailRecipients: input.emailRecipients === undefined ? previous?.emailRecipients ?? null : input.emailRecipients?.trim() || null,
      nextRunAt: enabled && intervalMinutes !== null ? new Date(Date.now() + intervalMinutes * 60_000) : null,
    };
  }

  async getMailSettings() {
    const settings = await this.db.mailerSettings.findUnique({ where: { id: 'default' } });
    if (!settings) return { configured: false, hasPassword: false, smtpHost: '', smtpPort: 587, secure: false, username: '', fromAddress: '', defaultRecipients: '' };
    return { configured: true, hasPassword: true, smtpHost: settings.smtpHost, smtpPort: settings.smtpPort, secure: settings.secure, username: settings.username, fromAddress: settings.fromAddress, defaultRecipients: settings.defaultRecipients ?? '' };
  }
  async saveMailSettings(input: MailInput) {
    const old = await this.db.mailerSettings.findUnique({ where: { id: 'default' } });
    if (!input.smtpHost?.trim() || !input.username?.trim() || !input.fromAddress?.trim()) throw new BadRequestException('SMTP host, username, and from address are required');
    if (!Number.isInteger(input.smtpPort) || input.smtpPort < 1 || input.smtpPort > 65535) throw new BadRequestException('SMTP port must be between 1 and 65535');
    if (!input.password && !old) throw new BadRequestException('SMTP password is required the first time mail is configured');
    const data = { smtpHost: input.smtpHost.trim(), smtpPort: input.smtpPort, secure: Boolean(input.secure), username: input.username.trim(), passwordEncrypted: input.password ? this.crypto.encrypt(input.password) : old!.passwordEncrypted, fromAddress: input.fromAddress.trim(), defaultRecipients: input.defaultRecipients?.trim() || null };
    await this.db.mailerSettings.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data });
    return this.getMailSettings();
  }
  async testMail(to: string) {
    if (!to?.includes('@')) throw new BadRequestException('Enter a valid test recipient email');
    await this.sendMail([to], 'EGX Version Tracker mail test', 'Email delivery is configured for EGX Version Tracker.');
    return { sent: true };
  }

  private parseRecipients(value?: string | null) { return [...new Set((value ?? '').split(/[;,\n]/).map((item) => item.trim()).filter(Boolean))]; }
  private async sendMail(recipients: string[], subject: string, text: string) {
    if (!recipients.length) return false;
    const settings = await this.db.mailerSettings.findUnique({ where: { id: 'default' } });
    if (!settings) throw new BadRequestException('Configure SMTP in Settings before sending snapshot email');
    const transport = nodemailer.createTransport({ host: settings.smtpHost, port: settings.smtpPort, secure: settings.secure, auth: { user: settings.username, pass: this.crypto.decrypt(settings.passwordEncrypted) } });
    await transport.sendMail({ from: settings.fromAddress, to: recipients.join(', '), subject, text });
    return true;
  }

  private matchesAny(patterns: string[], value: string) {
    return patterns.length === 0 || patterns.some((pattern) => {
      const escaped = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      return new RegExp(`^${escaped}$`, 'i').test(value);
    });
  }
  private matchesWorkloadAny(patterns: string[], namespace: string, workload: string) {
    return patterns.length === 0 || patterns.some((pattern) => {
      const separator = pattern.indexOf('/');
      return separator < 0
        ? this.matchesAny([pattern], workload)
        : this.matchesAny([pattern.slice(0, separator)], namespace) && this.matchesAny([pattern.slice(separator + 1)], workload);
    });
  }
  async capture(input: { environmentIds?: string[]; namespacePatterns?: string[]; workloadPatterns?: string[]; emailRecipients?: string | null }) {
    const environments = input.environmentIds?.length
      ? await this.db.environment.findMany({ where: { id: { in: input.environmentIds }, deletedAt: null }, orderBy: { name: 'asc' } })
      : await this.db.environment.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' } });
    const filter = { namespacePatterns: input.namespacePatterns?.length ? input.namespacePatterns : ['*'], workloadPatterns: input.workloadPatterns?.length ? input.workloadPatterns : ['*'] };
    const results: { name: string; success: boolean; snapshotComponents?: number; error?: string }[] = [];
    if (input.environmentIds?.length) {
      const activeIds = new Set(environments.map((environment) => environment.id));
      const missingIds = input.environmentIds.filter((id) => !activeIds.has(id));
      const archived = await this.db.environment.findMany({ where: { id: { in: missingIds } }, select: { id: true, name: true, deletedAt: true } });
      const unavailable = new Map(archived.map((environment) => [environment.id, { name: environment.name, reason: environment.deletedAt ? 'Environment is archived; restore it before collecting.' : 'Environment is unavailable.' }]));
      for (const id of missingIds) {
        const item = unavailable.get(id);
        results.push({ name: item?.name ?? `Unknown environment (${id})`, success: false, error: item?.reason ?? 'Environment no longer exists.' });
      }
    }
    const emailDetails: string[] = [];
    for (const environment of environments) {
      try {
        const result = await this.collector.collect(environment, { snapshotFilter: filter });
        results.push({ name: environment.name, success: true, snapshotComponents: result.snapshotComponents });
        emailDetails.push(...result.snapshotDetails.slice(0, 500 - emailDetails.length).map((item) => `${environment.name} | ${item.namespace} | ${item.workloadKind}/${item.workload} | ${item.podCount} Pods | ${item.container} | ${item.image} (${item.tag ?? 'no tag'}${item.digest ? `; ${item.digest}` : ''})`));
      } catch (error) {
        results.push({ name: environment.name, success: false, error: error instanceof Error ? error.message : 'Collection failed' });
      }
    }
    const succeeded = results.filter((item) => item.success).length;
    const failed = results.length - succeeded;
    const recipientSetting = input.emailRecipients ?? (await this.db.mailerSettings.findUnique({ where: { id: 'default' } }))?.defaultRecipients;
    let emailSent = false;
    if (recipientSetting) {
      const summary = results.map((item) => item.success ? `OK ${item.name}: ${item.snapshotComponents} component snapshots` : `FAILED ${item.name}: ${item.error}`).join('\n') || 'No environments were selected.';
      const details = emailDetails.length ? `\n\nRecorded versions:\n${emailDetails.join('\n')}${emailDetails.length >= 500 ? '\n[Details truncated at 500 components]' : ''}` : '';
      try { emailSent = await this.sendMail(this.parseRecipients(recipientSetting), `Snapshot ${failed ? 'finished with errors' : 'completed'}`, `${succeeded}/${results.length} environments succeeded.\n\n${summary}${details}`); }
      catch (error) { this.logger.error(`Could not send snapshot email: ${error instanceof Error ? error.message : 'mail error'}`); }
    }
    return { environments: results.length, succeeded, failed, snapshotComponents: results.reduce((sum, item) => sum + (item.snapshotComponents ?? 0), 0), emailSent, results };
  }
  async captureProfile(id: string) {
    const profile = await this.db.snapshotProfile.findUnique({ where: { id } });
    if (!profile) throw new BadRequestException('Snapshot profile not found');
    const result = await this.capture({ environmentIds: profile.environmentIds, namespacePatterns: profile.namespacePatterns, workloadPatterns: profile.workloadPatterns, emailRecipients: profile.emailRecipients });
    const status = result.failed === 0 ? 'SUCCEEDED' : result.succeeded ? 'PARTIAL' : 'FAILED';
    const message = `${result.succeeded}/${result.environments} environments succeeded; ${result.snapshotComponents} snapshots recorded`;
    await this.db.snapshotProfile.update({ where: { id }, data: { lastRunAt: new Date(), lastStatus: status, lastMessage: message } });
    return { ...result, status, message };
  }

  async checkComparison(input: { environmentIds?: string[]; namespacePatterns?: string[]; workloadPatterns?: string[] }) {
    const environments = await this.db.environment.findMany({
      where: input.environmentIds?.length ? { id: { in: input.environmentIds }, deletedAt: null } : { deletedAt: null },
      include: { runs: { orderBy: { startedAt: 'desc' }, take: 1 } },
      orderBy: { name: 'asc' },
    });
    const components = await this.db.component.findMany({ where: { environmentId: { in: environments.map((environment) => environment.id) } } });
    const scopeNamespaces = input.namespacePatterns?.length ? input.namespacePatterns : ['*'];
    const scopeWorkloads = input.workloadPatterns?.length ? input.workloadPatterns : ['*'];
    const byEnvironment = environments.map((environment) => {
      const items = components.filter((item) => item.environmentId === environment.id && this.matchesAny(scopeNamespaces, item.namespace) && this.matchesWorkloadAny(scopeWorkloads, item.namespace, item.workload));
      const run = environment.runs[0];
      const nodes = Array.isArray(run?.nodeSummary) ? run.nodeSummary as { architecture?: string | null }[] : [];
      const architectures = [...new Set(nodes.map((node) => node.architecture).filter((value): value is string => Boolean(value)))].sort();
      const workloadPods = new Map<string, number>();
      for (const item of items) {
        const key = `${item.namespace}\0${item.workloadKind}\0${item.workload}`;
        workloadPods.set(key, Math.max(workloadPods.get(key) ?? 0, item.podCount));
      }
      return {
        id: environment.id,
        name: environment.name,
        architectures,
        nodeCount: run?.nodeCount ?? null,
        lastCollectedAt: run?.finishedAt ?? run?.startedAt ?? null,
        workloadCount: new Set(items.map((item) => `${item.namespace}\0${item.workloadKind}\0${item.workload}`)).size,
        podCount: [...workloadPods.values()].reduce((sum, count) => sum + count, 0),
        containerCount: items.length,
        signatures: [...new Set(items.map((item) => `${item.namespace}\0${item.workloadKind}\0${item.workload}\0${item.container}`))].sort(),
        podShape: [...workloadPods].sort(([a], [b]) => a.localeCompare(b)),
      };
    });
    const enoughEnvironments = byEnvironment.length >= 2;
    const firstArch = JSON.stringify(byEnvironment[0]?.architectures ?? []);
    const sameArchitecture = enoughEnvironments && byEnvironment.every((environment) => environment.architectures.length > 0 && JSON.stringify(environment.architectures) === firstArch);
    const firstSignatures = JSON.stringify(byEnvironment[0]?.signatures ?? []);
    const sameWorkloads = enoughEnvironments && byEnvironment.every((environment) => JSON.stringify(environment.signatures) === firstSignatures);
    const firstPodShape = JSON.stringify(byEnvironment[0]?.podShape ?? []);
    const samePodCount = enoughEnvironments && byEnvironment.every((environment) => JSON.stringify(environment.podShape) === firstPodShape);
    const compatible = enoughEnvironments && sameArchitecture && sameWorkloads && samePodCount && (byEnvironment[0]?.signatures.length ?? 0) > 0;
    return {
      compatible,
      checks: { enoughEnvironments, sameArchitecture, sameWorkloads, samePodCount, hasSelectedWorkloads: (byEnvironment[0]?.signatures.length ?? 0) > 0 },
      reason: !enoughEnvironments ? 'Select at least two environments.' : !sameArchitecture ? 'Node architectures differ or have not been collected.' : !sameWorkloads ? 'The selected workloads or container counts differ between environments.' : !samePodCount ? 'Pod replica counts differ between environments.' : !compatible ? 'No workloads match this selection.' : 'Node architectures, workload/container sets, and pod counts match.',
      environments: byEnvironment.map(({ signatures: _signatures, podShape: _podShape, ...summary }) => summary),
    };
  }
  async checkProfileComparison(id: string) {
    const profile = await this.getProfile(id);
    return { profile, check: await this.checkComparison({ environmentIds: profile.environmentIds, namespacePatterns: profile.namespacePatterns, workloadPatterns: profile.workloadPatterns }) };
  }

  private async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const due = await this.db.snapshotProfile.findMany({ where: { enabled: true, intervalMinutes: { not: null }, nextRunAt: { lte: new Date() } } });
      for (const profile of due) {
        const intervalMinutes = profile.intervalMinutes ?? 60;
        await this.db.snapshotProfile.update({ where: { id: profile.id }, data: { nextRunAt: new Date(Date.now() + intervalMinutes * 60_000) } });
        try { await this.captureProfile(profile.id); }
        catch (error) { this.logger.error(`Scheduled profile ${profile.name} failed: ${error instanceof Error ? error.message : 'unknown error'}`); }
      }
    } catch (error) {
      this.logger.error(`Snapshot scheduler tick failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    } finally { this.ticking = false; }
  }
}

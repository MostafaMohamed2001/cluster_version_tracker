import { BadRequestException, Controller, Get, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.module';
import { EnvironmentsService } from '../environments/environments.service';
import { ClusterCollectorService } from './cluster-collector.service';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser, Permissions } from '../auth/auth.decorators';
import { NamespaceSummaryService } from './namespace-summary.service';
import { ExcelExportService } from './excel-export.service';
import { AuditLogService } from '../auth/audit-log.service';

@UseGuards(AuthGuard)
@Controller('environments/:environmentId')
export class VersionsController {
  constructor(private db: PrismaService, private environments: EnvironmentsService, private collector: ClusterCollectorService, private namespaceSummary: NamespaceSummaryService, private excelExport: ExcelExportService, private audit: AuditLogService) {}
  @Get('components') @Permissions('overview:read') async components(@Param('environmentId') environmentId: string, @Query('category') category?: string, @Query('search') search?: string, @Query('namespace') namespace?: string) {
    await this.environments.ensure(environmentId);
    return this.db.component.findMany({ where: { environmentId, ...(category ? { category: category as never } : {}), ...(namespace ? { namespace } : {}), ...(search ? { OR: [{ app: { contains: search, mode: 'insensitive' } }, { workload: { contains: search, mode: 'insensitive' } }, { container: { contains: search, mode: 'insensitive' } }, { image: { contains: search, mode: 'insensitive' } }, { namespace: { contains: search, mode: 'insensitive' } }] } : {}) }, orderBy: [{ category: 'asc' }, { namespace: 'asc' }, { app: 'asc' }] });
  }
  @Get('components/history') @Permissions('overview:read') async componentHistory(@Param('environmentId') environmentId: string, @Query('namespace') namespace?: string, @Query('workloadKind') workloadKind?: string, @Query('workload') workload?: string) {
    await this.environments.ensure(environmentId);
    if (!namespace || !workloadKind || !workload) throw new BadRequestException('namespace, workloadKind, and workload are required');
    return this.db.componentHistory.findMany({
      where: { environmentId, namespace, workloadKind, workload },
      include: { collectionRun: { select: { status: true, kubernetesVersion: true, kubectlVersion: true } } },
      orderBy: [{ collectedAt: 'desc' }, { container: 'asc' }],
    });
  }
  @Get('components/history/export.xlsx') @Permissions('reports:export') async exportComponentHistory(@Param('environmentId') environmentId: string, @Query('namespace') namespace: string | undefined, @Query('workloadKind') workloadKind: string | undefined, @Query('workload') workload: string | undefined, @Res() response: Response) {
    await this.environments.ensure(environmentId);
    if (!namespace || !workloadKind || !workload) throw new BadRequestException('namespace, workloadKind, and workload are required');
    const workbook = await this.excelExport.createComponentTimeline({ environmentId, namespace, workloadKind, workload });
    const safeName = workload.replace(/[^a-zA-Z0-9._-]/g, '_');
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); response.setHeader('Content-Disposition', `attachment; filename="timeline-${safeName}.xlsx"`);
    await workbook.xlsx.write(response); response.end();
  }
  @Get('namespaces') @Permissions('overview:read') async namespaces(@Param('environmentId') environmentId: string, @Query('category') category?: string, @Query('search') search?: string) {
    await this.environments.ensure(environmentId);
    return this.namespaceSummary.list(environmentId, category, search);
  }
  @Post('refresh') @Permissions('collection:run') async refresh(@Param('environmentId') id: string, @CurrentUser() actor: { id: string; name: string }) { const env = await this.environments.ensureActive(id); try { const result = await this.collector.collect(env); await this.audit.record(actor, { action: 'COLLECTION_REFRESHED', targetType: 'environment', targetId: id, targetName: env.name, details: { status: 'SUCCEEDED', components: result.components, namespaces: result.namespaces } }); return result; } catch (error) { await this.audit.record(actor, { action: 'COLLECTION_FAILED', targetType: 'environment', targetId: id, targetName: env.name }); throw error; } }
  @Get('export.xlsx') @Permissions('reports:export') async export(@Param('environmentId') environmentId: string, @Query('category') category: string | undefined, @Query('search') search: string | undefined, @Query('namespace') namespace: string | undefined, @Res() response: Response) {
    await this.environments.ensure(environmentId);
    const workbook = await this.excelExport.create({ environmentId, category, search, namespace });
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); response.setHeader('Content-Disposition', `attachment; filename="version-tracker-${environmentId}.xlsx"`);
    await workbook.xlsx.write(response); response.end();
  }
  @Get('export-general.xlsx') @Permissions('reports:export') async exportGeneral(@Param('environmentId') environmentId: string, @Res() response: Response) {
    await this.environments.ensure(environmentId);
    const workbook = await this.excelExport.create({ environmentId, generalOnly: true });
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); response.setHeader('Content-Disposition', `attachment; filename="version-tracker-general-${environmentId}.xlsx"`);
    await workbook.xlsx.write(response); response.end();
  }
  @Get('namespaces/export.xlsx') @Permissions('reports:export') async exportNamespaces(@Param('environmentId') environmentId: string, @Query('category') category: string | undefined, @Query('search') search: string | undefined, @Query('namespace') namespace: string | undefined, @Res() response: Response) {
    await this.environments.ensure(environmentId);
    const workbook = await this.excelExport.create({ environmentId, category, search, namespace, namespaceInventory: true });
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); response.setHeader('Content-Disposition', `attachment; filename="${namespace ? `namespace-${namespace}` : `namespaces-${environmentId}`}.xlsx"`);
    await workbook.xlsx.write(response); response.end();
  }
}

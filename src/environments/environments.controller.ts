import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Permissions } from '../auth/auth.decorators';
import { CurrentUser } from '../auth/auth.decorators';
import { AuditLogService } from '../auth/audit-log.service';
import { EnvironmentsService } from './environments.service';
import { EnvironmentDto, NamespaceRuleDto } from './dto';
import { NamespaceSummaryService } from '../versions/namespace-summary.service';
import { ExcelExportService } from '../versions/excel-export.service';
import type { Response } from 'express';

@UseGuards(AuthGuard)
@Controller('environments')
export class EnvironmentsController {
  constructor(private service: EnvironmentsService, private namespaces: NamespaceSummaryService, private excelExport: ExcelExportService, private audit: AuditLogService) {}
  @Get() @Permissions('overview:read') list() { return this.service.list(); }
  @Get('archived') @Permissions('environment:manage') listArchived() { return this.service.listArchived(); }
  @Get('namespaces') @Permissions('overview:read') allNamespaces(@Query('category') category?: string, @Query('search') search?: string) { return this.namespaces.list(undefined, category, search); }
  @Get('export.xlsx') @Permissions('reports:export') async exportAll(@Query('category') category: string | undefined, @Query('search') search: string | undefined, @Query('namespace') namespace: string | undefined, @Query('namespaceInventory') namespaceInventory: string | undefined, @Res() response: Response) {
    const workbook = await this.excelExport.create({ category, search, namespace, namespaceInventory: namespaceInventory === 'true' });
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); response.setHeader('Content-Disposition', `attachment; filename="${namespace ? `version-tracker-${namespace}` : 'version-tracker-all-environments'}.xlsx"`);
    await workbook.xlsx.write(response); response.end();
  }
  @Get('export-general.xlsx') @Permissions('reports:export') async exportGeneral(@Res() response: Response) {
    const workbook = await this.excelExport.create({ generalOnly: true });
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); response.setHeader('Content-Disposition', 'attachment; filename="version-tracker-general-all-environments.xlsx"');
    await workbook.xlsx.write(response); response.end();
  }
  @Post('export-preview') @Permissions('reports:export') previewExport(@Body() body: { environmentIds?: string[]; namespace?: string; namespaces?: string[]; resources?: { namespace: string; workloadKind: string; workload: string }[]; search?: string }) { return this.excelExport.previewConfiguredExport(body); }
  @Post('export-configured.xlsx') @Permissions('reports:export') async exportConfigured(@Body() body: { reportType?: string; environmentIds?: string[]; namespace?: string; namespaces?: string[]; resources?: { namespace: string; workloadKind: string; workload: string }[]; search?: string; columns?: string[]; generalColumns?: string[] }, @Res() response: Response, @CurrentUser() actor: { id: string; name: string }) {
    if (!['general', 'inventory', 'namespaces', 'comparison'].includes(body.reportType ?? '')) throw new BadRequestException('Choose a supported Excel report type.');
    if (body.reportType === 'comparison' && (body.environmentIds?.length ?? 0) < 2) throw new BadRequestException('Choose at least two environments to compare.');
    const workbook = await this.excelExport.createConfiguredExport({ reportType: body.reportType as 'general' | 'inventory' | 'namespaces' | 'comparison', environmentIds: body.environmentIds, namespace: body.namespace, namespaces: body.namespaces, resources: body.resources, search: body.search, columns: body.columns ?? [], generalColumns: body.generalColumns });
    await this.audit.record(actor, { action: 'EXCEL_EXPORTED', targetType: 'report', targetName: body.reportType, details: { environmentIds: body.environmentIds ?? [], namespace: body.namespace ?? null, namespaces: body.namespaces?.length ?? 0, resources: body.resources?.length ?? 0, columns: body.columns?.length ?? 0, generalColumns: body.generalColumns?.length ?? 0 } });
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); response.setHeader('Content-Disposition', `attachment; filename="version-tracker-${body.reportType}.xlsx"`);
    await workbook.xlsx.write(response); response.end();
  }
  @Post('refresh-all') @Permissions('collection:run') async refreshAll(@CurrentUser() actor: { id: string; name: string }) { const result = await this.service.refreshAll(); await this.audit.record(actor, { action: 'COLLECTION_REFRESHED', targetType: 'environment', targetName: 'All active environments', details: { succeeded: result.succeeded, failed: result.failed, total: result.environments } }); return result; }
  @Post() @Permissions('environment:manage') async create(@Body() dto: EnvironmentDto, @CurrentUser() actor: { id: string; name: string }) { const env = await this.service.create(dto); await this.audit.record(actor, { action: 'ENVIRONMENT_CREATED', targetType: 'environment', targetId: env.id, targetName: env.name, details: { type: env.type, connectionMode: env.connectionMode } }); return env; }
  @Patch(':id') @Permissions('environment:manage') async update(@Param('id') id: string, @Body() dto: Partial<EnvironmentDto>, @CurrentUser() actor: { id: string; name: string }) { const env = await this.service.update(id, dto); await this.audit.record(actor, { action: 'ENVIRONMENT_UPDATED', targetType: 'environment', targetId: id, targetName: env.name }); return env; }
  @Post(':id/restore') @Permissions('environment:manage') async restore(@Param('id') id: string, @CurrentUser() actor: { id: string; name: string }) { const env = await this.service.ensure(id); const result = await this.service.restore(id); await this.audit.record(actor, { action: 'ENVIRONMENT_RESTORED', targetType: 'environment', targetId: id, targetName: env.name }); return result; }
  @Delete(':id/permanent') @Permissions('environment:manage') async permanentlyRemove(@Param('id') id: string, @CurrentUser() actor: { id: string; name: string }) { const env = await this.service.ensure(id); const result = await this.service.permanentlyRemove(id); await this.audit.record(actor, { action: 'ENVIRONMENT_DELETED_PERMANENTLY', targetType: 'environment', targetId: id, targetName: env.name }); return result; }
  @Delete(':id') @Permissions('environment:manage') async remove(@Param('id') id: string, @CurrentUser() actor: { id: string; name: string }) { const env = await this.service.ensure(id); const result = await this.service.remove(id); if (!result.alreadyArchived) await this.audit.record(actor, { action: 'ENVIRONMENT_ARCHIVED', targetType: 'environment', targetId: id, targetName: env.name }); return result; }
  @Post(':id/test-connection') @Permissions('environment:manage') async test(@Param('id') id: string, @CurrentUser() actor: { id: string; name: string }) { const env = await this.service.ensure(id); const result = await this.service.test(id); await this.audit.record(actor, { action: 'CONNECTION_TESTED', targetType: 'environment', targetId: id, targetName: env.name, details: { successful: result.success } }); return result; }
  @Get(':id/namespace-rules') @Permissions('overview:read') rules(@Param('id') id: string) { return this.service.rules(id); }
  @Post(':id/namespace-rules') @Permissions('namespace-rules:manage') addRule(@Param('id') id: string, @Body() dto: NamespaceRuleDto) { return this.service.addRule(id, dto); }
  @Delete(':id/namespace-rules/:ruleId') @Permissions('namespace-rules:manage') deleteRule(@Param('id') id: string, @Param('ruleId') ruleId: string) { return this.service.deleteRule(id, ruleId); }
}

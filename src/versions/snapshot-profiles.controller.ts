import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Put, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { Permissions } from '../auth/auth.decorators';
import { ExcelExportService } from './excel-export.service';
import { SnapshotProfilesService } from './snapshot-profiles.service';

type ProfileBody = { name?: string; environmentIds?: string[]; namespacePatterns?: string[]; workloadPatterns?: string[]; intervalMinutes?: number | null; enabled?: boolean; emailRecipients?: string | null };
type MailBody = { smtpHost: string; smtpPort: number; secure: boolean; username: string; password?: string; fromAddress: string; defaultRecipients?: string };

@UseGuards(AuthGuard)
@Controller('snapshots')
export class SnapshotProfilesController {
  constructor(private profiles: SnapshotProfilesService, private excel: ExcelExportService) {}

  @Get('profiles') @Permissions('snapshots:manage') list() { return this.profiles.listProfiles(); }
  @Post('profiles') @Permissions('snapshots:manage') create(@Body() body: ProfileBody) { return this.profiles.createProfile(body); }
  @Patch('profiles/:id') @Permissions('snapshots:manage') update(@Param('id') id: string, @Body() body: ProfileBody) { return this.profiles.updateProfile(id, body); }
  @Delete('profiles/:id') @Permissions('snapshots:manage') remove(@Param('id') id: string) { return this.profiles.deleteProfile(id); }
  @Post('profiles/:id/capture') @Permissions('snapshots:manage') captureProfile(@Param('id') id: string) { return this.profiles.captureProfile(id); }
  @Get('profiles/:id/export.xlsx') @Permissions('snapshots:manage') async exportProfile(@Param('id') id: string, @Res() response: Response) {
    const profile = await this.profiles.getProfile(id);
    const workbook = await this.excel.create({ environmentIds: profile.environmentIds, namespacePatterns: profile.namespacePatterns, workloadPatterns: profile.workloadPatterns, profileName: profile.name });
    const safeName = profile.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); response.setHeader('Content-Disposition', `attachment; filename="profile-${safeName}.xlsx"`);
    await workbook.xlsx.write(response); response.end();
  }
  @Get('profiles/:id/compare.xlsx') @Permissions('snapshots:manage') async compareProfile(@Param('id') id: string, @Res() response: Response) {
    const { profile, check } = await this.profiles.checkProfileComparison(id);
    if (!check.compatible) throw new BadRequestException(check.reason);
    const workbook = await this.excel.createComparison({ environmentIds: profile.environmentIds, namespacePatterns: profile.namespacePatterns, workloadPatterns: profile.workloadPatterns });
    const safeName = profile.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); response.setHeader('Content-Disposition', `attachment; filename="comparison-${safeName}.xlsx"`);
    await workbook.xlsx.write(response); response.end();
  }

  @Post('capture') @Permissions('snapshots:manage') capture(@Body() body: ProfileBody) { return this.profiles.capture(body); }
  @Post('compare-check') @Permissions('snapshots:manage') compareCheck(@Body() body: ProfileBody) { return this.profiles.checkComparison(body); }
  @Get('mail') @Permissions('snapshots:manage') mailSettings() { return this.profiles.getMailSettings(); }
  @Put('mail') @Permissions('snapshots:manage') saveMailSettings(@Body() body: MailBody) { return this.profiles.saveMailSettings(body); }
  @Post('mail/test') @Permissions('snapshots:manage') testMail(@Body() body: { to: string }) { return this.profiles.testMail(body.to); }
}

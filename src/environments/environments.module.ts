import { Module } from '@nestjs/common';
import { EnvironmentsController } from './environments.controller';
import { EnvironmentsService } from './environments.service';
import { ClusterCollectorService } from '../versions/cluster-collector.service';
import { AuthModule } from '../auth/auth.module';
import { NamespaceSummaryService } from '../versions/namespace-summary.service';
import { ExcelExportService } from '../versions/excel-export.service';
import { SnapshotProfilesService } from '../versions/snapshot-profiles.service';
@Module({ imports: [AuthModule], controllers: [EnvironmentsController], providers: [EnvironmentsService, ClusterCollectorService, NamespaceSummaryService, ExcelExportService, SnapshotProfilesService], exports: [EnvironmentsService, ClusterCollectorService, NamespaceSummaryService, ExcelExportService, SnapshotProfilesService] })
export class EnvironmentsModule {}

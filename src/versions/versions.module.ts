import { Module } from '@nestjs/common';
import { VersionsController } from './versions.controller';
import { EnvironmentsModule } from '../environments/environments.module';
import { AuthModule } from '../auth/auth.module';
import { SnapshotProfilesController } from './snapshot-profiles.controller';
@Module({ imports: [AuthModule, EnvironmentsModule], controllers: [VersionsController, SnapshotProfilesController] })
export class VersionsModule {}

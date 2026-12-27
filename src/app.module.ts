import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { SecurityModule } from './security/security.module';
import { AuthModule } from './auth/auth.module';
import { EnvironmentsModule } from './environments/environments.module';
import { VersionsModule } from './versions/versions.module';

@Module({ imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, SecurityModule, AuthModule, EnvironmentsModule, VersionsModule] })
export class AppModule {}

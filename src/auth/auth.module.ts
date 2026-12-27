import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuditLogService } from './audit-log.service';
@Module({ imports: [JwtModule.register({ secret: process.env.JWT_SECRET, signOptions: { expiresIn: '8h' } })], controllers: [AuthController], providers: [AuthGuard, AuditLogService], exports: [AuthGuard, AuditLogService, JwtModule] })
export class AuthModule {}

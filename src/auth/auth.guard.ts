import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ROLES_KEY } from './auth.decorators';
import { PERMISSIONS_KEY } from './permissions';
import { PrismaService } from '../prisma/prisma.module';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private jwt: JwtService, private reflector: Reflector, private db: PrismaService) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    if (!token) throw new UnauthorizedException('Bearer token required');
    let payload: { sub?: string };
    try { payload = await this.jwt.verifyAsync(token); } catch { throw new UnauthorizedException('Invalid or expired token'); }
    if (!payload.sub) throw new UnauthorizedException('Invalid token subject');
    const user = await this.db.user.findUnique({ where: { id: payload.sub }, include: { accessRole: true } });
    if (!user || !user.isActive) throw new UnauthorizedException('User is unavailable');
    req.user = { sub: user.id, id: user.id, email: user.email, name: user.name, role: user.role, accessRoleId: user.accessRoleId, accessRoleName: user.isSuperAdmin ? 'Super Admin' : user.accessRole?.name ?? 'Unassigned', permissions: user.accessRole?.permissions ?? [], isSuperAdmin: user.isSuperAdmin, isActive: user.isActive };
    const roles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (!req.user.isSuperAdmin && roles?.length && !roles.includes(req.user.role)) throw new ForbiddenException('Insufficient role');
    const permissions = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);
    if (!req.user.isSuperAdmin && permissions?.length && !permissions.every((permission) => req.user.permissions.includes(permission))) throw new ForbiddenException('Missing required permission');
    return true;
  }
}

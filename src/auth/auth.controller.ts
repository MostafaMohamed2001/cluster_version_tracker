import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, UnauthorizedException, UseGuards, BadRequestException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { IsArray, IsBoolean, IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.module';
import { AuthGuard } from './auth.guard';
import { AVAILABLE_PERMISSIONS, CurrentUser, Permissions } from './auth.decorators';
import { AuditLogService } from './audit-log.service';

class LoginDto { @IsEmail() email!: string; @IsString() @MinLength(8) password!: string; }
class CreateUserDto { @IsString() @MinLength(2) name!: string; @IsEmail() email!: string; @IsString() @MinLength(12) password!: string; @IsString() accessRoleId!: string; }
class UpdateUserDto { @IsOptional() @IsString() @MinLength(2) name?: string; @IsOptional() @IsEmail() email?: string; @IsOptional() @IsString() accessRoleId?: string | null; @IsOptional() @IsBoolean() isActive?: boolean; @IsOptional() @IsString() @MinLength(12) password?: string; }
class RoleDto { @IsString() @MinLength(2) name!: string; @IsOptional() @IsString() description?: string; @IsArray() @IsString({ each: true }) permissions!: string[]; }

@Controller('auth')
export class AuthController {
  constructor(private db: PrismaService, private jwt: JwtService, private audit: AuditLogService) {}

  private userView(user: { id: string; name: string; email: string; role: string; accessRoleId: string | null; isSuperAdmin: boolean; isActive: boolean; accessRole?: { name: string; permissions: string[] } | null }) {
    return { id: user.id, name: user.name, email: user.email, role: user.role, accessRoleId: user.accessRoleId, accessRoleName: user.isSuperAdmin ? 'Super Admin' : user.accessRole?.name ?? 'Unassigned', permissions: user.accessRole?.permissions ?? [], isSuperAdmin: user.isSuperAdmin, isActive: user.isActive };
  }
  private cleanPermissions(input: string[]) {
    const allowed = new Set(AVAILABLE_PERMISSIONS.map((permission) => permission.key));
    const permissions = [...new Set(input ?? [])];
    if (permissions.some((permission) => !allowed.has(permission as never))) throw new BadRequestException('Role contains an unknown permission');
    if (permissions.some((permission) => permission !== 'users:manage') && !permissions.includes('overview:read')) permissions.push('overview:read');
    return permissions;
  }

  @Post('login') async login(@Body() body: LoginDto) {
    const user = await this.db.user.findUnique({ where: { email: body.email.toLowerCase() }, include: { accessRole: true } });
    if (!user || !user.isActive || !(await bcrypt.compare(body.password, user.passwordHash))) throw new UnauthorizedException('Invalid email or password');
    const accessToken = await this.jwt.signAsync({ sub: user.id, email: user.email, role: user.role });
    return { accessToken, user: this.userView(user) };
  }

  @Get('me') @UseGuards(AuthGuard) me(@CurrentUser() user: ReturnType<AuthController['userView']>) { return user; }

  @Get('access-control') @UseGuards(AuthGuard) @Permissions('users:manage')
  async accessControl() {
    const [roles, users] = await Promise.all([
      this.db.accessRole.findMany({ orderBy: [{ isSystem: 'desc' }, { name: 'asc' }] }),
      this.db.user.findMany({ include: { accessRole: true }, orderBy: [{ isSuperAdmin: 'desc' }, { name: 'asc' }] }),
    ]);
    return { roles, users: users.map((user) => this.userView(user)), permissions: AVAILABLE_PERMISSIONS };
  }
  @Get('audit-events') @UseGuards(AuthGuard) @Permissions('users:manage') recentAuditEvents() { return this.audit.recent(100); }

  @Post('roles') @UseGuards(AuthGuard) @Permissions('users:manage')
  async createRole(@Body() body: RoleDto, @CurrentUser() actor: { id: string; name: string }) {
    const role = await this.db.accessRole.create({ data: { name: body.name.trim(), description: body.description?.trim() || null, permissions: this.cleanPermissions(body.permissions), isSystem: false } });
    await this.audit.record(actor, { action: 'ROLE_CREATED', targetType: 'role', targetId: role.id, targetName: role.name, details: { permissionCount: role.permissions.length } });
    return role;
  }
  @Patch('roles/:id') @UseGuards(AuthGuard) @Permissions('users:manage')
  async updateRole(@Param('id') id: string, @Body() body: RoleDto, @CurrentUser() actor: { id: string; name: string }) {
    const existing = await this.db.accessRole.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Role not found');
    const role = await this.db.accessRole.update({ where: { id }, data: { ...(existing.isSystem ? {} : { name: body.name.trim() }), description: body.description?.trim() || null, permissions: this.cleanPermissions(body.permissions) } });
    await this.audit.record(actor, { action: 'ROLE_UPDATED', targetType: 'role', targetId: role.id, targetName: role.name, details: { permissionCount: role.permissions.length } });
    return role;
  }
  @Delete('roles/:id') @UseGuards(AuthGuard) @Permissions('users:manage')
  async deleteRole(@Param('id') id: string, @CurrentUser() actor: { id: string; name: string }) {
    const role = await this.db.accessRole.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem) throw new BadRequestException('Built-in roles cannot be deleted');
    if (role._count.users) throw new BadRequestException('Move all users to another role before deleting this role');
    await this.db.accessRole.delete({ where: { id } }); await this.audit.record(actor, { action: 'ROLE_DELETED', targetType: 'role', targetId: id, targetName: role.name }); return { deleted: true };
  }

  @Post('users') @UseGuards(AuthGuard) @Permissions('users:manage')
  async createUser(@Body() body: CreateUserDto, @CurrentUser() actor: { id: string; name: string }) {
    const role = await this.db.accessRole.findUnique({ where: { id: body.accessRoleId } });
    if (!role) throw new BadRequestException('Select a valid role');
    const user = await this.db.user.create({ data: { name: body.name.trim(), email: body.email.toLowerCase(), passwordHash: await bcrypt.hash(body.password, 12), accessRoleId: role.id }, include: { accessRole: true } });
    await this.audit.record(actor, { action: 'USER_CREATED', targetType: 'user', targetId: user.id, targetName: user.email, details: { accessRole: role.name } });
    return this.userView(user);
  }
  @Patch('users/:id') @UseGuards(AuthGuard) @Permissions('users:manage')
  async updateUser(@Param('id') id: string, @Body() body: UpdateUserDto, @CurrentUser() actor: { id: string; name: string }) {
    const existing = await this.db.user.findUnique({ where: { id }, include: { accessRole: true } });
    if (!existing) throw new NotFoundException('User not found');
    if (existing.isSuperAdmin && (body.isActive === false || body.accessRoleId !== undefined)) throw new BadRequestException('Super Admin status and access cannot be changed here');
    if (actor.id === id && body.isActive === false) throw new BadRequestException('You cannot deactivate your own account');
    if (actor.id === id && body.accessRoleId !== undefined) throw new BadRequestException('You cannot change your own role');
    if (body.accessRoleId) {
      const role = await this.db.accessRole.findUnique({ where: { id: body.accessRoleId } });
      if (!role) throw new BadRequestException('Select a valid role');
    }
    const user = await this.db.user.update({ where: { id }, data: { ...(body.name ? { name: body.name.trim() } : {}), ...(body.email ? { email: body.email.toLowerCase() } : {}), ...(body.accessRoleId !== undefined ? { accessRoleId: body.accessRoleId } : {}), ...(body.isActive !== undefined ? { isActive: body.isActive } : {}), ...(body.password ? { passwordHash: await bcrypt.hash(body.password, 12) } : {}) }, include: { accessRole: true } });
    const action = body.isActive === false ? 'USER_DISABLED' : body.isActive === true ? 'USER_ENABLED' : body.accessRoleId !== undefined ? 'USER_ROLE_CHANGED' : body.password ? 'USER_PASSWORD_RESET' : 'USER_UPDATED';
    await this.audit.record(actor, { action, targetType: 'user', targetId: user.id, targetName: user.email, details: body.accessRoleId ? { accessRole: user.accessRole?.name } : undefined });
    return this.userView(user);
  }
}

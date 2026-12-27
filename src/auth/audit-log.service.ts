import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.module';

type AuditActor = { id: string; name: string };
type AuditInput = { action: string; targetType: string; targetId?: string | null; targetName?: string | null; details?: Record<string, unknown> };

@Injectable()
export class AuditLogService {
  constructor(private db: PrismaService) {}

  record(actor: AuditActor, input: AuditInput) {
    return this.db.auditEvent.create({ data: { actorId: actor.id, actorName: actor.name, action: input.action, targetType: input.targetType, targetId: input.targetId ?? null, targetName: input.targetName ?? null, details: input.details as never } });
  }

  recent(limit = 100) {
    return this.db.auditEvent.findMany({ take: Math.min(Math.max(limit, 1), 200), orderBy: { createdAt: 'desc' }, select: { id: true, actorName: true, action: true, targetType: true, targetName: true, details: true, createdAt: true } });
  }
}

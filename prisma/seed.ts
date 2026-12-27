import 'dotenv/config';
import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';

async function main() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) for initial admin creation');
  const db = new PrismaClient();
  try {
    const exists = await db.user.findUnique({ where: { email: email.toLowerCase() } });
    const superAdmin = await db.user.findFirst({ where: { isSuperAdmin: true } });
    if (!exists && !superAdmin) await db.user.create({ data: { email: email.toLowerCase(), name: process.env.ADMIN_NAME ?? 'Administrator', passwordHash: await bcrypt.hash(password, 12), role: Role.ADMIN, isSuperAdmin: true } });
    else if (exists && !superAdmin) await db.user.update({ where: { id: exists.id }, data: { isSuperAdmin: true, accessRoleId: null } });
  } finally { await db.$disconnect(); }
}
void main();

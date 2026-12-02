import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '@school/shared';
import type { ScopedPrisma } from '../prisma/prisma.service';

/**
 * Teachers may only work on sections they are assigned to (as class or subject teacher) for
 * the year. Admins and other staff with the permission are not limited.
 */
export async function assertSectionAccess(db: ScopedPrisma, user: AuthUser, sectionId: string, academicYearId: string): Promise<void> {
  if (user.isSuperAdmin || user.userType !== 'TEACHER') return;
  const assigned = await db.teacherAssignment.count({ where: { teacherId: user.id, sectionId, academicYearId } });
  if (!assigned) throw new ForbiddenException('You are not assigned to this section');
}

/** Sections a teacher is assigned to for the year, or null when not limited. */
export async function accessibleSections(db: ScopedPrisma, user: AuthUser, academicYearId: string): Promise<string[] | null> {
  if (user.isSuperAdmin || user.userType !== 'TEACHER') return null;
  const rows = await db.teacherAssignment.findMany({ where: { teacherId: user.id, academicYearId }, select: { sectionId: true } });
  return [...new Set(rows.map((r) => r.sectionId))];
}

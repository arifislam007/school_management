/**
 * Idempotent seed: safe to run many times.
 *  - one institute
 *  - the 5 system roles; SuperAdmin always gets every permission, other system roles get
 *    their defaults only when first created (later edits made in the UI are kept)
 *  - one SuperAdmin user (must change password on first login)
 *
 * Academic setup (see seed-sample.ts), only for a school with no academic years yet:
 *  - production (Docker): years, classes, sections, groups, subjects and exams, but no students
 *  - local development with SEED_SAMPLE_DATA=true: the same plus 50 sample students
 *  - the throwaway e2e stack sets ALLOW_SAMPLE_DATA_IN_PRODUCTION=true to get the students too
 */
import { PrismaClient } from '@prisma/client';
import { ALL_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, PERMISSIONS_ADDED_LATER, SystemRole } from '@school/shared';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { DEFAULT_GRADE_SCALE } from '../src/modules/exam/grading';
import { seedSampleAcademic } from './seed-sample';

const prisma = new PrismaClient();

const ROLE_DESCRIPTIONS: Record<string, string> = {
  SuperAdmin: 'Full access to everything',
  Admin: 'School administration',
  ClassTeacher: 'Manages own section: attendance and all subject marks',
  SubjectTeacher: 'Enters marks for assigned subjects',
  Accountant: 'Fee collection, vouchers and finance reports',
};

async function seedInstitute() {
  const existing = await prisma.institute.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } });
  if (existing) return existing;
  const id = randomUUID();
  return prisma.institute.create({
    data: {
      id,
      instituteId: id,
      name: process.env.SEED_INSTITUTE_NAME ?? 'Puspokoli School',
      eiin: process.env.SEED_INSTITUTE_EIIN ?? undefined,
    },
  });
}

async function seedRoles(instituteId: string) {
  const roles: Record<string, string> = {};
  for (const name of Object.values(SystemRole)) {
    const defaults = DEFAULT_ROLE_PERMISSIONS[name];
    const settingKey = `seeded_permissions:${name}`;
    let role = await prisma.role.findUnique({ where: { instituteId_name: { instituteId, name } } });
    if (!role) {
      role = await prisma.role.create({
        data: {
          instituteId,
          name,
          description: ROLE_DESCRIPTIONS[name],
          isSystem: true,
          permissions: { create: defaults.map((permission) => ({ permission, instituteId })) },
        },
      });
      console.warn(`  created role ${name}`);
    } else {
      // Grant default permissions introduced since the last seed, once. Anything an admin
      // removed from the role on purpose was seeded before, so it is not added back.
      const record = await prisma.setting.findUnique({ where: { instituteId_key: { instituteId, key: settingKey } } });
      const alreadySeeded = new Set<string>(
        record ? (record.value as string[]) : defaults.filter((p) => !PERMISSIONS_ADDED_LATER.includes(p)),
      );
      const fresh = defaults.filter((p) => !alreadySeeded.has(p));
      if (fresh.length) {
        await prisma.rolePermission.createMany({
          data: fresh.map((permission) => ({ permission, roleId: role!.id, instituteId })),
          skipDuplicates: true,
        });
        console.warn(`  role ${name}: added new permissions ${fresh.join(', ')}`);
      }
    }
    await prisma.setting.upsert({
      where: { instituteId_key: { instituteId, key: settingKey } },
      create: { instituteId, key: settingKey, value: defaults },
      update: { value: defaults },
    });
    roles[name] = role.id;
  }

  // SuperAdmin keeps the full catalog, including permissions added in later releases.
  const superId = roles[SystemRole.SuperAdmin];
  await prisma.rolePermission.createMany({
    data: ALL_PERMISSIONS.map((permission) => ({ permission, roleId: superId, instituteId })),
    skipDuplicates: true,
  });
  return roles;
}

async function seedAdmin(instituteId: string, superAdminRoleId: string) {
  const username = process.env.SEED_ADMIN_USERNAME ?? 'superadmin';
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'Admin@12345';
  const existing = await prisma.user.findUnique({ where: { username } });
  if (existing) return;
  await prisma.user.create({
    data: {
      instituteId,
      username,
      fullName: 'Super Admin',
      userType: 'ADMIN',
      passwordHash: await bcrypt.hash(password, 12),
      mustChangePassword: true,
      roles: { create: { roleId: superAdminRoleId, instituteId } },
    },
  });
  console.warn(`  created user "${username}" (password from SEED_ADMIN_PASSWORD, must be changed on first login)`);
}

/** Every school gets the Bangladesh GPA scale and CQ/MCQ/Practical parts, once. */
async function seedExamDefaults(instituteId: string) {
  if (!(await prisma.gradeScale.findFirst({ where: { instituteId } }))) {
    const scale = await prisma.gradeScale.create({ data: { instituteId, name: 'Bangladesh GPA', isDefault: true } });
    await prisma.gradeRange.createMany({
      data: DEFAULT_GRADE_SCALE.map((r) => ({ instituteId, scaleId: scale.id, minPercent: r.min, maxPercent: r.max, letter: r.letter, gp: r.gp, remark: r.remark })),
    });
    console.warn('  created default grade scale');
  }
  if (!(await prisma.shortCode.count({ where: { instituteId } }))) {
    await prisma.shortCode.createMany({
      data: [
        { instituteId, code: 'CQ', name: 'Creative (written)', serial: 1 },
        { instituteId, code: 'MCQ', name: 'Multiple choice', serial: 2 },
        { instituteId, code: 'PR', name: 'Practical', serial: 3 },
      ],
    });
    console.warn('  created short codes CQ, MCQ, PR');
  }
}

async function main() {
  console.warn('Seeding database...');
  const institute = await seedInstitute();
  const roles = await seedRoles(institute.id);
  await seedAdmin(institute.id, roles[SystemRole.SuperAdmin]);
  await seedExamDefaults(institute.id);
  const production = process.env.NODE_ENV === 'production';
  const sampleStudents = production
    ? process.env.ALLOW_SAMPLE_DATA_IN_PRODUCTION === 'true'
    : process.env.SEED_SAMPLE_DATA === 'true';
  if (production || sampleStudents) await seedSampleAcademic(prisma, institute.id, { students: sampleStudents });
  console.warn('Seed complete.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

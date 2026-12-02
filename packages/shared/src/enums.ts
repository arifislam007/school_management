export const SystemRole = {
  SuperAdmin: 'SuperAdmin',
  Admin: 'Admin',
  ClassTeacher: 'ClassTeacher',
  SubjectTeacher: 'SubjectTeacher',
  Accountant: 'Accountant',
} as const;
export type SystemRole = (typeof SystemRole)[keyof typeof SystemRole];

export const UserType = {
  ADMIN: 'ADMIN',
  TEACHER: 'TEACHER',
  STAFF: 'STAFF',
} as const;
export type UserType = (typeof UserType)[keyof typeof UserType];

export const Gender = { MALE: 'MALE', FEMALE: 'FEMALE', OTHER: 'OTHER' } as const;
export type Gender = (typeof Gender)[keyof typeof Gender];

export const Religion = {
  ISLAM: 'ISLAM',
  HINDUISM: 'HINDUISM',
  BUDDHISM: 'BUDDHISM',
  CHRISTIANITY: 'CHRISTIANITY',
  OTHER: 'OTHER',
} as const;
export type Religion = (typeof Religion)[keyof typeof Religion];

export const AuditAction = { CREATE: 'CREATE', UPDATE: 'UPDATE', DELETE: 'DELETE' } as const;
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

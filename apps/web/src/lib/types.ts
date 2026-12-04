export interface RoleRef {
  id: string;
  name: string;
  isSystem: boolean;
}

export interface UserRow {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  mobile: string | null;
  designation: string | null;
  userType: 'ADMIN' | 'TEACHER' | 'STAFF';
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  hasSignature: boolean;
  createdAt: string;
  roles: RoleRef[];
}

export interface RoleRow {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  userCount?: number;
}

export interface MenuDef {
  key: string;
  label: string;
  labelBn: string;
  actions: string[];
}

export interface Institute {
  id: string;
  name: string;
  nameBn: string | null;
  eiin: string | null;
  instituteCode: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  logoKey: string | null;
  headTeacherName: string | null;
  headSignatureKey: string | null;
}

export interface AuditRow {
  id: string;
  actorName: string | null;
  module: string;
  entity: string;
  entityId: string | null;
  action: 'CREATE' | 'UPDATE' | 'DELETE';
  before: unknown;
  after: unknown;
  ip: string | null;
  createdAt: string;
}

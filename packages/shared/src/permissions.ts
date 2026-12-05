/**
 * Permission catalog. A permission key is `<menu>:<action>`.
 * The sidebar, API guards and the role matrix all read from this single list.
 */
export interface MenuDef {
  key: string;
  label: string;
  labelBn: string;
  actions: readonly string[];
}

export const MENUS = [
  { key: 'dashboard', label: 'Dashboard', labelBn: 'ড্যাশবোর্ড', actions: ['view'] },
  {
    key: 'academic_setup',
    label: 'Academic Setup',
    labelBn: 'একাডেমিক সেটআপ',
    actions: ['view', 'create', 'update', 'delete'],
  },
  {
    key: 'students',
    label: 'Students',
    labelBn: 'শিক্ষার্থী',
    actions: ['view', 'create', 'update', 'delete', 'export', 'promote'],
  },
  {
    key: 'attendance',
    label: 'Student Attendance',
    labelBn: 'শিক্ষার্থী হাজিরা',
    actions: ['view', 'create', 'update', 'delete', 'export', 'settings'],
  },
  { key: 'notice', label: 'Notice', labelBn: 'নোটিশ', actions: ['view', 'create', 'update', 'delete'] },
  {
    key: 'routine',
    label: 'Routine',
    labelBn: 'রুটিন',
    actions: ['view', 'create', 'update', 'delete', 'export'],
  },
  {
    key: 'exam',
    label: 'Exam',
    labelBn: 'পরীক্ষা',
    actions: ['view', 'create', 'update', 'delete', 'mark_entry', 'process', 'publish', 'export'],
  },
  {
    key: 'special_exam',
    label: 'Special Exam',
    labelBn: 'বিশেষ পরীক্ষা',
    actions: ['view', 'create', 'update', 'delete', 'mark_entry', 'export'],
  },
  { key: 'sms', label: 'SMS', labelBn: 'এসএমএস', actions: ['view', 'send', 'manage'] },
  {
    key: 'admission',
    label: 'Online Admission',
    labelBn: 'অনলাইন ভর্তি',
    actions: ['view', 'update', 'approve', 'export'],
  },
  {
    key: 'fees',
    label: 'Fees',
    labelBn: 'ফি',
    actions: ['view', 'collect', 'cancel', 'setup', 'waiver', 'export'],
  },
  {
    key: 'accounts',
    label: 'Accounts',
    labelBn: 'হিসাব',
    actions: ['view', 'voucher', 'cancel', 'setup', 'export'],
  },
  { key: 'migration', label: 'Data Migration', labelBn: 'ডাটা মাইগ্রেশন', actions: ['view', 'run'] },
  { key: 'users', label: 'Users', labelBn: 'ব্যবহারকারী', actions: ['view', 'create', 'update', 'delete'] },
  {
    key: 'roles',
    label: 'Roles & Permissions',
    labelBn: 'রোল ও অনুমতি',
    actions: ['view', 'create', 'update', 'delete'],
  },
  { key: 'institute', label: 'Institute Profile', labelBn: 'প্রতিষ্ঠান প্রোফাইল', actions: ['view', 'update'] },
  { key: 'audit', label: 'Audit Log', labelBn: 'অডিট লগ', actions: ['view'] },
] as const satisfies readonly MenuDef[];

export type MenuKey = (typeof MENUS)[number]['key'];

export const ALL_PERMISSIONS: string[] = MENUS.flatMap((m) =>
  m.actions.map((a: string) => `${m.key}:${a}`),
);

export const perm = (menu: MenuKey, action: string): string => `${menu}:${action}`;

/**
 * Permissions added after the first release. On upgrade, the seed grants these to system roles
 * whose defaults include them, without re-adding anything an admin removed on purpose.
 */
export const PERMISSIONS_ADDED_LATER: string[] = [
  'attendance:settings',
  'fees:view',
  'fees:collect',
  'fees:cancel',
  'fees:setup',
  'fees:waiver',
  'fees:export',
  'accounts:view',
  'accounts:voucher',
  'accounts:cancel',
  'accounts:setup',
  'accounts:export',
];

/** Default permissions for system roles. SuperAdmin bypasses permission checks entirely. */
export const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  SuperAdmin: ALL_PERMISSIONS,
  Admin: ALL_PERMISSIONS.filter((p) => !p.startsWith('migration:') && p !== 'roles:delete'),
  ClassTeacher: [
    'dashboard:view',
    'students:view',
    'students:export',
    'attendance:view',
    'attendance:create',
    'attendance:update',
    'attendance:export',
    'notice:view',
    'routine:view',
    'exam:view',
    'exam:mark_entry',
    'exam:export',
    'special_exam:view',
    'special_exam:mark_entry',
  ],
  SubjectTeacher: [
    'dashboard:view',
    'students:view',
    'attendance:view',
    'notice:view',
    'routine:view',
    'exam:view',
    'exam:mark_entry',
    'special_exam:view',
    'special_exam:mark_entry',
  ],
  Accountant: [
    'dashboard:view',
    'students:view',
    'notice:view',
    'admission:view',
    'admission:export',
    'sms:view',
    // Cancelling a receipt or voucher is left to Admin.
    'fees:view',
    'fees:collect',
    'fees:setup',
    'fees:waiver',
    'fees:export',
    'accounts:view',
    'accounts:voucher',
    'accounts:setup',
    'accounts:export',
  ],
};

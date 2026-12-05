import {
  AccountBookOutlined,
  AuditOutlined,
  BarChartOutlined,
  ControlOutlined,
  BankOutlined,
  BookOutlined,
  CalendarOutlined,
  CheckSquareOutlined,
  CloudUploadOutlined,
  DashboardOutlined,
  DollarOutlined,
  FileTextOutlined,
  GiftOutlined,
  FileDoneOutlined,
  FileExcelOutlined,
  RiseOutlined,
  UnorderedListOutlined,
  UserAddOutlined,
  FormOutlined,
  MessageOutlined,
  NotificationOutlined,
  SafetyOutlined,
  SettingOutlined,
  StarOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import type { ReactNode } from 'react';

export interface NavItem {
  key: string;
  path?: string;
  icon: ReactNode;
  /** Shown if the user has this permission (SuperAdmin sees everything). */
  permission?: string;
  /** False while the module is still to be built in a later phase. */
  ready?: boolean;
  children?: NavItem[];
}

export const NAV: NavItem[] = [
  { key: 'dashboard', path: '/dashboard', icon: <DashboardOutlined />, permission: 'dashboard:view', ready: true },
  { key: 'academic_setup', path: '/academic-setup', icon: <SettingOutlined />, permission: 'academic_setup:view', ready: true },
  {
    key: 'students',
    icon: <UserOutlined />,
    children: [
      { key: 'student_list', path: '/students', icon: <UnorderedListOutlined />, permission: 'students:view', ready: true },
      { key: 'student_register', path: '/students/register', icon: <UserAddOutlined />, permission: 'students:create', ready: true },
      { key: 'student_import', path: '/students/import', icon: <FileExcelOutlined />, permission: 'students:create', ready: true },
      { key: 'student_promotion', path: '/students/promotion', icon: <RiseOutlined />, permission: 'students:promote', ready: true },
    ],
  },
  {
    key: 'attendance',
    icon: <CheckSquareOutlined />,
    children: [
      { key: 'attendance_take', path: '/attendance', icon: <CheckSquareOutlined />, permission: 'attendance:view', ready: true },
      { key: 'attendance_reports', path: '/attendance/reports', icon: <BarChartOutlined />, permission: 'attendance:view', ready: true },
      { key: 'attendance_settings', path: '/attendance/settings', icon: <ControlOutlined />, permission: 'attendance:settings', ready: true },
    ],
  },
  { key: 'notice', path: '/notices-admin', icon: <NotificationOutlined />, permission: 'notice:view', ready: true },
  { key: 'routine', path: '/routine', icon: <CalendarOutlined />, permission: 'routine:view', ready: true },
  {
    key: 'exam',
    icon: <BookOutlined />,
    children: [
      { key: 'exam_settings', path: '/exam', icon: <SettingOutlined />, permission: 'exam:view', ready: true },
      { key: 'exam_config', path: '/exam/config', icon: <ControlOutlined />, permission: 'exam:view', ready: true },
      { key: 'exam_fourth', path: '/exam/fourth-subject', icon: <StarOutlined />, permission: 'exam:view', ready: true },
      { key: 'exam_marks', path: '/exam/marks', icon: <FormOutlined />, permission: 'exam:mark_entry', ready: true },
      { key: 'exam_results', path: '/exam/results', icon: <BarChartOutlined />, permission: 'exam:view', ready: true },
    ],
  },
  { key: 'special_exam', path: '/special-exam', icon: <StarOutlined />, permission: 'special_exam:view', ready: true },
  {
    key: 'sms',
    icon: <MessageOutlined />,
    children: [
      { key: 'sms_send', path: '/sms', icon: <MessageOutlined />, permission: 'sms:send', ready: true },
      { key: 'sms_logs', path: '/sms/logs', icon: <UnorderedListOutlined />, permission: 'sms:view', ready: true },
      { key: 'sms_settings', path: '/sms/settings', icon: <ControlOutlined />, permission: 'sms:manage', ready: true },
    ],
  },
  { key: 'admission', path: '/admission-admin', icon: <FormOutlined />, permission: 'admission:view', ready: true },
  {
    key: 'fees',
    icon: <DollarOutlined />,
    children: [
      { key: 'fee_collect', path: '/fees/collect', icon: <DollarOutlined />, permission: 'fees:collect', ready: true },
      { key: 'fee_receipts', path: '/fees/receipts', icon: <FileTextOutlined />, permission: 'fees:view', ready: true },
      { key: 'fee_reports', path: '/fees/reports', icon: <BarChartOutlined />, permission: 'fees:view', ready: true },
      { key: 'fee_waivers', path: '/fees/waivers', icon: <GiftOutlined />, permission: 'fees:view', ready: true },
      { key: 'fee_setup', path: '/fees/setup', icon: <SettingOutlined />, permission: 'fees:view', ready: true },
    ],
  },
  {
    key: 'accounts',
    icon: <AccountBookOutlined />,
    children: [
      { key: 'acc_vouchers', path: '/accounts/vouchers', icon: <FileDoneOutlined />, permission: 'accounts:view', ready: true },
      { key: 'acc_reports', path: '/accounts/reports', icon: <BarChartOutlined />, permission: 'accounts:view', ready: true },
      { key: 'acc_ledgers', path: '/accounts/ledgers', icon: <UnorderedListOutlined />, permission: 'accounts:view', ready: true },
    ],
  },
  { key: 'migration', path: '/migration', icon: <CloudUploadOutlined />, permission: 'migration:view', ready: true },
  {
    key: 'users_roles',
    icon: <TeamOutlined />,
    children: [
      { key: 'users', path: '/users', icon: <UserOutlined />, permission: 'users:view', ready: true },
      { key: 'roles', path: '/roles', icon: <SafetyOutlined />, permission: 'roles:view', ready: true },
      { key: 'institute', path: '/institute', icon: <BankOutlined />, permission: 'institute:view', ready: true },
      { key: 'audit', path: '/audit', icon: <AuditOutlined />, permission: 'audit:view', ready: true },
    ],
  },
];

export const COMING_SOON_ICON = <FileDoneOutlined />;

/** Removes items the user may not see, and groups left empty. */
export function filterNav(items: NavItem[], can: (p: string) => boolean): NavItem[] {
  return items.flatMap((item) => {
    if (item.children) {
      const children = filterNav(item.children, can);
      return children.length ? [{ ...item, children }] : [];
    }
    return !item.permission || can(item.permission) ? [item] : [];
  });
}

/** Finds the nav item whose path is the longest prefix of the current path. */
export function activeNav(items: NavItem[], pathname: string): { key?: string; parent?: string } {
  let best: { key?: string; parent?: string; len: number } = { len: 0 };
  const visit = (list: NavItem[], parent?: string) => {
    for (const item of list) {
      if (item.path && (pathname === item.path || pathname.startsWith(`${item.path}/`)) && item.path.length > best.len) {
        best = { key: item.key, parent, len: item.path.length };
      }
      if (item.children) visit(item.children, item.key);
    }
  };
  visit(items);
  return { key: best.key, parent: best.parent };
}

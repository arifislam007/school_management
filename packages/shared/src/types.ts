export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuthUser {
  id: string;
  instituteId: string;
  username: string;
  fullName: string;
  userType: string;
  roles: string[];
  permissions: string[];
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
}

export interface LoginResponse {
  accessToken: string;
  expiresIn: number;
  user: AuthUser;
}

export interface ApiErrorBody {
  statusCode: number;
  message: string;
  errors?: Record<string, string[]>;
}

export interface DashboardSummary {
  academicYear: string | null;
  totalStudents: number;
  maleStudents: number;
  femaleStudents: number;
  staffCount: number;
  classCount: number;
  sectionCount: number;
  classWiseStudents: { className: string; classNameBn?: string | null; total: number }[];
  smsBalance: { general: number; masking: number };
  todayAttendance: { present: number; absent: number; late: number; total: number };
  latestNotices: { id: string; title: string; publishDate: string }[];
  /** This year's Full Free and Sponsored (fee-exempt) students. */
  freeStudents: {
    total: number;
    categories: { id: string; name: string; nameBn: string | null; count: number }[];
    byClass: { className: string; classNameBn: string | null; total: number; counts: Record<string, number> }[];
  };
}

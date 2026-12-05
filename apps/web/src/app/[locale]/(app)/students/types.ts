import type { Address } from '@school/shared';

export interface Ref {
  id: string;
  name: string;
}

export interface Enrollment {
  id: string;
  academicYearId?: string;
  roll: number;
  registrationNo: string | null;
  academicYear: Ref & { isCurrent: boolean };
  class: Ref & { numericValue: number };
  shift: Ref;
  section: Ref;
  group: Ref | null;
  category: (Ref & { feeExempt?: boolean }) | null;
}

export interface StudentListRow {
  id: string;
  studentCode: string;
  name: string;
  nameBn: string | null;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  religion: string;
  mobile: string | null;
  guardianMobile: string | null;
  fatherName: string | null;
  motherName: string | null;
  isActive: boolean;
  hasPhoto: boolean;
  enrollment: Enrollment;
}

export interface StudentDetail {
  id: string;
  studentCode: string;
  name: string;
  nameBn: string | null;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  religion: string;
  dateOfBirth: string | null;
  bloodGroup: string | null;
  birthRegNo: string | null;
  mobile: string | null;
  email: string | null;
  fatherName: string | null;
  motherName: string | null;
  guardianName: string | null;
  guardianRelation: string | null;
  guardianMobile: string | null;
  presentAddress: Address | null;
  permanentAddress: Address | null;
  isActive: boolean;
  hasPhoto: boolean;
  enrollments: (Enrollment & { academicYearId: string; classId: string; sectionId: string; groupId: string | null; categoryId: string | null })[];
}

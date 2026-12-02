'use client';

import { useQuery } from '@tanstack/react-query';
import { Select, Space } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { currentYearId, useAcademicOptions, useLocalName } from './academic';
import { api } from './api';

export interface ExamRow {
  id: string;
  academicYearId: string;
  name: string;
  nameBn: string | null;
  kind: 'TUTORIAL' | 'HALF_YEARLY' | 'YEARLY' | 'GRAND_FINAL' | 'OTHER';
  serial: number;
  startDate: string | null;
  endDate: string | null;
  admitInstructions: string | null;
  admitOpen: boolean;
}

export function useExams(academicYearId?: string) {
  return useQuery({
    queryKey: ['exams', academicYearId],
    queryFn: () => api<ExamRow[]>('/exams', { query: { academicYearId } }),
    enabled: Boolean(academicYearId),
  });
}

export interface ExamPick {
  yearId?: string;
  examId?: string;
  classId?: string;
  sectionId?: string;
}

/** Year → exam → class (→ section) selectors shared by the exam pages. */
export function ExamPicker({ value, onChange, withSection, sectionRequired }: { value: ExamPick; onChange: (v: ExamPick) => void; withSection?: boolean; sectionRequired?: boolean }) {
  const t = useTranslations('exam');
  const name = useLocalName();
  const { data: opts } = useAcademicOptions();
  const { data: exams } = useExams(value.yearId);
  useEffect(() => {
    if (opts && !value.yearId) onChange({ ...value, yearId: currentYearId(opts) });
  }, [opts, value, onChange]);
  return (
    <Space wrap>
      <Select style={{ width: 100 }} value={value.yearId} onChange={(yearId) => onChange({ yearId })} options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} />
      <Select
        style={{ width: 180 }}
        placeholder={t('exam')}
        value={value.examId}
        onChange={(examId) => onChange({ ...value, examId })}
        options={exams?.map((e) => ({ value: e.id, label: name(e) }))}
      />
      <Select
        style={{ width: 140 }}
        placeholder={t('class')}
        value={value.classId}
        onChange={(classId) => onChange({ ...value, classId, sectionId: undefined })}
        options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))}
      />
      {withSection && (
        <Select
          allowClear={!sectionRequired}
          style={{ width: 220 }}
          placeholder={t('section')}
          disabled={!value.classId}
          value={value.sectionId}
          onChange={(sectionId) => onChange({ ...value, sectionId })}
          options={opts?.sections.filter((s) => s.classId === value.classId).map((s) => ({ value: s.id, label: s.label }))}
        />
      )}
    </Space>
  );
}

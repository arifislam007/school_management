'use client';

import { useQuery } from '@tanstack/react-query';
import { Alert, Avatar, Col, Form, Select, Tag } from 'antd';
import { UserOutlined } from '@ant-design/icons';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { api, apiBlob } from './api';

export interface Option {
  id: string;
  name: string;
  nameBn?: string | null;
}
export interface YearOption extends Option {
  isActive: boolean;
  isCurrent: boolean;
}
export interface ClassOption extends Option {
  numericValue: number;
  hasGroups: boolean;
}
export interface SectionOption extends Option {
  classId: string;
  shiftId: string;
  label: string;
}
export interface AcademicOptions {
  years: YearOption[];
  classes: ClassOption[];
  shifts: Option[];
  sections: SectionOption[];
  groups: Option[];
  categories: CategoryOption[];
}
export interface CategoryOption extends Option {
  /** Pays no fees (Full Free, Sponsored). */
  feeExempt?: boolean;
}

/** All academic lookup lists (years, classes, sections, ...), cached for the session. */
export function useAcademicOptions() {
  return useQuery({
    queryKey: ['academic-options'],
    queryFn: () => api<AcademicOptions>('/academic/setup/options'),
    staleTime: 60_000,
  });
}

/** Display name in the current language. */
export function useLocalName() {
  const locale = useLocale();
  return (o?: Option | null) => (o ? (locale === 'bn' && o.nameBn) || o.name : '');
}

export const currentYearId = (opts?: AcademicOptions) =>
  opts?.years.find((y) => y.isCurrent)?.id ?? opts?.years.find((y) => y.isActive)?.id;

export interface PlacementValue {
  academicYearId?: string;
  classId?: string;
  sectionId?: string;
  groupId?: string | null;
  categoryId?: string | null;
}

/**
 * Year → class → section → group → category pickers. The section list follows the chosen class,
 * and the group picker only appears for classes that use groups.
 */
export function PlacementFields({
  value,
  onChange,
  errors = {},
  span = 6,
  required = true,
}: {
  value: PlacementValue;
  onChange: (next: PlacementValue) => void;
  errors?: Partial<Record<keyof PlacementValue, string>>;
  span?: number;
  required?: boolean;
}) {
  const t = useTranslations('students');
  const name = useLocalName();
  const { data: opts } = useAcademicOptions();
  const cls = opts?.classes.find((c) => c.id === value.classId);
  const sections = opts?.sections.filter((s) => s.classId === value.classId) ?? [];

  const item = (key: keyof PlacementValue, label: string, node: React.ReactNode, req = required) => (
    <Col xs={24} sm={12} md={span}>
      <Form.Item label={label} required={req} validateStatus={errors[key] ? 'error' : undefined} help={errors[key]}>
        {node}
      </Form.Item>
    </Col>
  );

  return (
    <>
      {item(
        'academicYearId',
        t('year'),
        <Select
          value={value.academicYearId}
          onChange={(academicYearId) => onChange({ ...value, academicYearId })}
          options={opts?.years.filter((y) => y.isActive).map((y) => ({ value: y.id, label: y.name }))}
        />,
      )}
      {item(
        'classId',
        t('class'),
        <Select
          value={value.classId}
          showSearch
          optionFilterProp="label"
          onChange={(classId) => onChange({ ...value, classId, sectionId: undefined, groupId: null })}
          options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))}
        />,
      )}
      {item(
        'sectionId',
        t('section'),
        <Select
          value={value.sectionId}
          disabled={!value.classId}
          onChange={(sectionId) => onChange({ ...value, sectionId })}
          popupMatchSelectWidth={false}
          // The class is already chosen above, so show only shift and section.
          options={sections.map((s) => ({ value: s.id, label: [name(opts?.shifts.find((sh) => sh.id === s.shiftId)), name(s)].filter(Boolean).join(' / '), title: s.label }))}
        />,
      )}
      {cls?.hasGroups &&
        item(
          'groupId',
          t('group'),
          <Select
            value={value.groupId ?? undefined}
            onChange={(groupId) => onChange({ ...value, groupId })}
            options={opts?.groups.map((g) => ({ value: g.id, label: name(g) }))}
          />,
        )}
      {item(
        'categoryId',
        t('category'),
        <>
          <CategorySelect value={value.categoryId} onChange={(categoryId) => onChange({ ...value, categoryId })} />
          {opts?.categories.find((c) => c.id === value.categoryId)?.feeExempt && (
            <Alert type="success" showIcon style={{ marginTop: 6, padding: '2px 8px' }} message={t('feeFreeHint')} />
          )}
        </>,
        false,
      )}
    </>
  );
}

/** Tag shown next to a fee-exempt category such as Full Free or Sponsored. */
export function FeeFreeTag() {
  const t = useTranslations('students');
  return <Tag color="purple" style={{ marginInlineEnd: 0 }}>{t('feeFree')}</Tag>;
}

/** Student category picker; Full Free and Sponsored (fee-exempt) categories are marked. */
export function CategorySelect({
  value,
  onChange,
  placeholder,
  size,
  style,
  allowClear = true,
}: {
  value?: string | null;
  onChange: (id: string | null) => void;
  placeholder?: string;
  size?: 'small' | 'middle';
  style?: React.CSSProperties;
  allowClear?: boolean;
}) {
  const { data: opts } = useAcademicOptions();
  const name = useLocalName();
  return (
    <Select
      allowClear={allowClear}
      size={size}
      style={style ?? { width: '100%' }}
      placeholder={placeholder}
      value={value ?? undefined}
      onChange={(v) => onChange(v ?? null)}
      popupMatchSelectWidth={false}
      options={opts?.categories.map((c) => ({
        value: c.id,
        label: (
          <span>
            {name(c)} {c.feeExempt && <FeeFreeTag />}
          </span>
        ),
      }))}
    />
  );
}

/** Student photo, loaded with the access token (a plain <img> cannot send it). */
export function StudentPhoto({ studentId, hasPhoto, size = 40, version = 0 }: { studentId: string; hasPhoto: boolean; size?: number; version?: number }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!hasPhoto) {
      setUrl(undefined);
      return;
    }
    let objectUrl: string | undefined;
    let cancelled = false;
    apiBlob(`/students/${studentId}/photo`)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => setUrl(undefined));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [studentId, hasPhoto, version]);
  return <Avatar size={size} src={url} icon={!url ? <UserOutlined /> : undefined} shape="square" />;
}

/** Downloads a file from the API (with the access token) and saves it. */
export async function downloadFile(path: string, filename: string) {
  const blob = await apiBlob(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

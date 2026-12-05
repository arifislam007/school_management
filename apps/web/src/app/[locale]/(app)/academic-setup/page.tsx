'use client';

import { SUBJECT_TYPES } from '@school/shared';
import { useQuery } from '@tanstack/react-query';
import { Card, Tabs, Tag } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { useAcademicOptions, useLocalName } from '@/lib/academic';
import { api } from '@/lib/api';
import { SetupTab, type Row, type TabConfig } from './setup-tab';

const yesNo = (v: boolean, yes: string) => (v ? <Tag color="green">{yes}</Tag> : null);

function AcademicSetupContent() {
  const t = useTranslations();
  const f = (k: string) => t(`academic.fields.${k}` as 'academic.fields.name');
  const name = useLocalName();
  const { data: opts } = useAcademicOptions();
  const { data: teachers } = useQuery({
    queryKey: ['setup', 'teachers'],
    queryFn: () => api<{ id: string; fullName: string; username: string }[]>('/academic/setup/teachers'),
  });
  const { data: subjects } = useQuery({
    queryKey: ['setup', 'subjects', {}],
    queryFn: () => api<Row[]>('/academic/setup/subjects'),
  });

  const tabs = useMemo((): TabConfig[] => {
    const classOpts = (opts?.classes ?? []).map((c) => ({ value: c.id, label: name(c) }));
    const shiftOpts = (opts?.shifts ?? []).map((s) => ({ value: s.id, label: name(s) }));
    const groupOpts = (opts?.groups ?? []).map((g) => ({ value: g.id, label: name(g) }));
    const yearOpts = (opts?.years ?? []).map((y) => ({ value: y.id, label: y.name }));
    const sectionOpts = (opts?.sections ?? []).map((s) => ({ value: s.id, label: s.label }));
    const teacherOpts = (teachers ?? []).map((u) => ({ value: u.id, label: `${u.fullName} (${u.username})` }));
    const typeOpts = SUBJECT_TYPES.map((v) => ({ value: v, label: t(`academic.types.${v}`) }));
    const nameCols = [
      { title: f('name'), dataIndex: 'name' },
      { title: f('nameBn'), dataIndex: 'nameBn' },
    ];
    const serialCol = { title: f('serial'), dataIndex: 'serial', width: 80 };
    const simpleFields = [
      { name: 'name', type: 'text', required: true },
      { name: 'nameBn', type: 'text' },
      { name: 'serial', type: 'number' },
    ] as TabConfig['fields'];

    return [
      {
        entity: 'academic-years',
        columns: [
          { title: f('name'), dataIndex: 'name', render: (v, r) => <>{v} {r.isCurrent && <Tag color="blue">{t('academic.current')}</Tag>}</> },
          serialCol,
          { title: f('startDate'), dataIndex: 'startDate', render: (v) => (v ? dayjs(v).format('DD MMM YYYY') : '') },
          { title: f('endDate'), dataIndex: 'endDate', render: (v) => (v ? dayjs(v).format('DD MMM YYYY') : '') },
          { title: f('isActive'), dataIndex: 'isActive', render: (v) => (v ? <Tag color="green">{t('common.active')}</Tag> : <Tag>{t('common.inactive')}</Tag>) },
        ],
        fields: [
          { name: 'name', type: 'text', required: true },
          { name: 'serial', type: 'number' },
          { name: 'startDate', type: 'date' },
          { name: 'endDate', type: 'date' },
          { name: 'isActive', type: 'switch' },
          { name: 'isCurrent', type: 'switch' },
        ],
        defaults: { serial: new Date().getFullYear(), isActive: true, isCurrent: false },
      },
      {
        entity: 'classes',
        columns: [
          ...nameCols,
          { title: f('numericValue'), dataIndex: 'numericValue', width: 120 },
          { title: f('hasGroups'), dataIndex: 'hasGroups', render: (v) => yesNo(v, t('common.yes')) },
        ],
        fields: [
          { name: 'name', type: 'text', required: true },
          { name: 'nameBn', type: 'text' },
          { name: 'numericValue', type: 'number', required: true },
          { name: 'serial', type: 'number' },
          { name: 'hasGroups', type: 'switch', span: 24 },
        ],
        defaults: { serial: 0, hasGroups: false },
      },
      { entity: 'shifts', columns: [...nameCols, serialCol], fields: simpleFields, defaults: { serial: 0 } },
      {
        entity: 'sections',
        columns: [
          { title: f('classId'), dataIndex: ['class', 'name'] },
          { title: f('shiftId'), dataIndex: ['shift', 'name'] },
          { title: f('name'), dataIndex: 'name' },
          { title: f('capacity'), dataIndex: 'capacity', width: 100 },
        ],
        fields: [
          { name: 'classId', type: 'select', required: true, options: classOpts },
          { name: 'shiftId', type: 'select', required: true, options: shiftOpts },
          { name: 'name', type: 'text', required: true },
          { name: 'capacity', type: 'number' },
          { name: 'serial', type: 'number' },
        ],
        defaults: { serial: 0 },
        filters: [
          { name: 'classId', placeholder: f('classId'), options: classOpts },
          { name: 'shiftId', placeholder: f('shiftId'), options: shiftOpts },
        ],
      },
      { entity: 'groups', columns: [...nameCols, serialCol], fields: simpleFields, defaults: { serial: 0 } },
      {
        entity: 'categories',
        columns: [...nameCols, serialCol, { title: f('feeExempt'), dataIndex: 'feeExempt', render: (v) => yesNo(v, t('common.yes')) }],
        fields: [...simpleFields, { name: 'feeExempt', type: 'switch', span: 24 }],
        defaults: { serial: 0, feeExempt: false },
      },
      {
        entity: 'subjects',
        columns: [
          { title: f('classId'), dataIndex: ['class', 'name'] },
          { title: f('groupId'), dataIndex: ['group', 'name'], render: (v) => v ?? t('academic.allGroups') },
          { title: f('code'), dataIndex: 'code', width: 90 },
          { title: f('name'), dataIndex: 'name' },
          { title: f('type'), dataIndex: 'type', render: (v) => t(`academic.types.${v}` as 'academic.types.COMPULSORY') },
          { title: f('canBeFourth'), dataIndex: 'canBeFourth', render: (v) => yesNo(v, t('common.yes')) },
        ],
        fields: [
          { name: 'classId', type: 'select', required: true, options: classOpts },
          { name: 'groupId', type: 'select', options: groupOpts, allowClear: true },
          { name: 'code', type: 'text', required: true },
          { name: 'name', type: 'text', required: true },
          { name: 'nameBn', type: 'text' },
          { name: 'type', type: 'select', required: true, options: typeOpts },
          { name: 'canBeFourth', type: 'switch' },
          { name: 'serial', type: 'number' },
        ],
        defaults: { type: 'COMPULSORY', canBeFourth: false, serial: 0, groupId: null },
        filters: [
          { name: 'classId', placeholder: f('classId'), options: classOpts },
          { name: 'groupId', placeholder: f('groupId'), options: groupOpts },
        ],
      },
      {
        entity: 'teacher-assignments',
        searchable: false,
        columns: [
          { title: f('academicYearId'), dataIndex: ['academicYear', 'name'], width: 100 },
          { title: f('sectionId'), render: (_, r) => `${r.section.class.name} / ${r.section.shift.name} / ${r.section.name}` },
          { title: f('teacherId'), dataIndex: ['teacher', 'fullName'] },
          {
            title: f('subjectId'),
            render: (_, r) => (r.isClassTeacher ? <Tag color="purple">{f('isClassTeacher')}</Tag> : `${r.subject?.code} ${r.subject?.name}`),
          },
        ],
        fields: [
          { name: 'academicYearId', type: 'select', required: true, options: yearOpts },
          { name: 'teacherId', type: 'select', required: true, options: teacherOpts },
          { name: 'sectionId', type: 'select', required: true, options: sectionOpts, span: 24 },
          { name: 'isClassTeacher', type: 'switch' },
          {
            name: 'subjectId',
            type: 'select',
            required: true,
            hidden: (v) => Boolean(v.isClassTeacher),
            // Only subjects of the chosen section's class.
            filterOptions: (v) => {
              const classId = opts?.sections.find((s) => s.id === v.sectionId)?.classId;
              return (subjects ?? [])
                .filter((s) => s.classId === classId)
                .map((s) => ({ value: s.id, label: `${s.code} ${s.name}${s.group ? ` (${s.group.name})` : ''}` }));
            },
          },
        ],
        defaults: {
          isClassTeacher: false,
          academicYearId: opts?.years.find((y) => y.isCurrent)?.id,
          subjectId: null,
        },
        filters: [
          { name: 'academicYearId', placeholder: f('academicYearId'), options: yearOpts },
          { name: 'sectionId', placeholder: f('sectionId'), options: sectionOpts },
          { name: 'teacherId', placeholder: f('teacherId'), options: teacherOpts },
        ],
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts, teachers, subjects, t]);

  return (
    <>
      <PageHeader title={t('academic.title')} />
      <Card>
        <Tabs
          destroyInactiveTabPane
          items={tabs.map((cfg) => ({
            key: cfg.entity,
            label: t(`academic.tabs.${cfg.entity}`),
            children: <SetupTab config={cfg} />,
          }))}
        />
      </Card>
    </>
  );
}

export default function AcademicSetupPage() {
  return (
    <RequirePermission permission="academic_setup:view">
      <AcademicSetupContent />
    </RequirePermission>
  );
}

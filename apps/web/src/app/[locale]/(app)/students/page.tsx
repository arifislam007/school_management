'use client';

import { DeleteOutlined, DownloadOutlined, EyeOutlined, FileExcelOutlined, IdcardOutlined, PlusOutlined, StopOutlined, CheckCircleOutlined, TagsOutlined } from '@ant-design/icons';
import { GENDERS, type Paginated } from '@school/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Input, Modal, Popconfirm, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { Link } from '@/i18n/routing';
import { CategorySelect, currentYearId, FeeFreeTag, StudentPhoto, useAcademicOptions, useLocalName } from '@/lib/academic';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useJobStartedNotice } from '@/lib/jobs';
import { IdCardModal, type IdCardScope } from './id-card-modal';
import type { StudentListRow } from './types';

interface Filters {
  page: number;
  pageSize: number;
  search?: string;
  academicYearId?: string;
  classId?: string;
  sectionId?: string;
  shiftId?: string;
  groupId?: string;
  categoryId?: string;
  gender?: string;
  isActive?: string;
}

function StudentsContent() {
  const t = useTranslations();
  const ts = useTranslations('students');
  const name = useLocalName();
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const [q, setQ] = useState<Filters>({ page: 1, pageSize: 25, isActive: 'true' });
  const notifyJob = useJobStartedNotice();
  const [selected, setSelected] = useState<string[]>([]);
  const [cardScope, setCardScope] = useState<IdCardScope | null>(null);
  const [categoryFor, setCategoryFor] = useState<string[] | null>(null);
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const setCategory = useMutation({
    mutationFn: (v: { studentIds: string[]; categoryId: string | null }) =>
      api<{ updated: number }>('/students/category', { method: 'POST', body: { ...v, academicYearId: q.academicYearId ?? currentYearId(opts) } }),
    onSuccess: (r) => {
      message.success(ts('categoryUpdated', { count: r.updated }));
      setCategoryFor(null);
      void queryClient.invalidateQueries({ queryKey: ['students'] });
      void queryClient.invalidateQueries({ queryKey: ['fee-account'] });
    },
    onError: (e) => message.error((e as Error).message),
  });
  const exportList = useMutation({
    mutationFn: () => {
      const { page: _p, pageSize: _s, ...filters } = q;
      return api('/students/export', { method: 'POST', query: { ...filters } });
    },
    onSuccess: () => notifyJob(),
    onError: (err) => message.error((err as Error).message),
  });

  // Default to the current academic year once the options load.
  useEffect(() => {
    if (!q.academicYearId && opts) setQ((cur) => ({ ...cur, academicYearId: currentYearId(opts) }));
  }, [opts, q.academicYearId]);

  const students = useQuery({
    queryKey: ['students', q],
    queryFn: () => api<Paginated<StudentListRow>>('/students', { query: { ...q } }),
    enabled: Boolean(q.academicYearId),
    placeholderData: keepPreviousData,
  });

  const set = (patch: Partial<Filters>) => {
    setQ((cur) => ({ ...cur, ...patch, page: 1 }));
    setSelected([]);
  };
  const openIdCards = () => {
    const { page: _p, pageSize: _s, ...filters } = q;
    setCardScope(
      selected.length
        ? { kind: 'selected', studentIds: selected, academicYearId: q.academicYearId }
        : { kind: 'filters', filters, total: students.data?.total ?? 0, firstStudentId: students.data?.items[0]?.id },
    );
  };
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['students'] });

  const status = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api(`/students/${id}/status`, { method: 'PATCH', body: { isActive } }),
    onSuccess: () => {
      message.success(t('common.saved'));
      refresh();
    },
    onError: (err) => message.error((err as Error).message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/students/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      message.success(t('common.deleted'));
      refresh();
    },
    onError: (err) => message.error((err as Error).message),
  });

  const sections = opts?.sections.filter((s) => !q.classId || s.classId === q.classId) ?? [];
  const opt = (list: { id: string; name: string; nameBn?: string | null }[] | undefined) =>
    (list ?? []).map((o) => ({ value: o.id, label: name(o) }));

  if (opts && !opts.years.length) return <Alert type="info" showIcon message={ts('noYear')} />;

  return (
    <>
      <PageHeader
        title={ts('title')}
        extra={
          (
            <Space wrap>
              {can('students:update') && selected.length > 0 && (
                <Button icon={<TagsOutlined />} onClick={() => { setNewCategory(null); setCategoryFor(selected); }}>
                  {ts('setCategory', { count: selected.length })}
                </Button>
              )}
              {can('students:export') && (
                <Button icon={<IdcardOutlined />} onClick={openIdCards} disabled={!students.data?.total}>
                  {selected.length ? ts('idCardsSelected', { count: selected.length }) : ts('idCards')}
                </Button>
              )}
              {can('students:export') && (
                <Button icon={<DownloadOutlined />} loading={exportList.isPending} onClick={() => exportList.mutate()}>
                  {ts('export')}
                </Button>
              )}
              {can('students:create') && (
                <Link href="/students/import">
                  <Button icon={<FileExcelOutlined />}>{ts('import')}</Button>
                </Link>
              )}
              {can('students:create') && (
                <Link href="/students/register">
                  <Button type="primary" icon={<PlusOutlined />}>
                    {ts('register')}
                  </Button>
                </Link>
              )}
            </Space>
          )
        }
      />
      <Card>
        <Space wrap style={{ marginBottom: 16 }}>
          <Select
            style={{ width: 110 }}
            value={q.academicYearId}
            onChange={(academicYearId) => set({ academicYearId })}
            options={opts?.years.map((y) => ({ value: y.id, label: y.name }))}
          />
          <Select
            allowClear
            placeholder={ts('class')}
            style={{ width: 140 }}
            value={q.classId}
            onChange={(classId) => set({ classId, sectionId: undefined })}
            options={opt(opts?.classes)}
          />
          <Select
            allowClear
            placeholder={ts('section')}
            style={{ width: 200 }}
            value={q.sectionId}
            onChange={(sectionId) => set({ sectionId })}
            options={sections.map((s) => ({ value: s.id, label: s.label }))}
          />
          <Select allowClear placeholder={ts('shift')} style={{ width: 120 }} value={q.shiftId} onChange={(shiftId) => set({ shiftId })} options={opt(opts?.shifts)} />
          <Select allowClear placeholder={ts('group')} style={{ width: 150 }} value={q.groupId} onChange={(groupId) => set({ groupId })} options={opt(opts?.groups)} />
          <Select allowClear placeholder={ts('category')} style={{ width: 160 }} value={q.categoryId} onChange={(categoryId) => set({ categoryId })} options={opt(opts?.categories)} />
          <Select
            allowClear
            placeholder={ts('gender')}
            style={{ width: 110 }}
            value={q.gender}
            onChange={(gender) => set({ gender })}
            options={GENDERS.map((g) => ({ value: g, label: ts(`genders.${g}`) }))}
          />
          <Select
            style={{ width: 120 }}
            value={q.isActive ?? ''}
            onChange={(isActive) => set({ isActive: isActive || undefined })}
            options={[
              { value: '', label: t('common.all') },
              { value: 'true', label: t('common.active') },
              { value: 'false', label: t('common.inactive') },
            ]}
          />
          <Input.Search allowClear placeholder={ts('searchPlaceholder')} style={{ width: 240 }} onSearch={(search) => set({ search: search || undefined })} />
        </Space>

        <Table<StudentListRow>
          rowKey="id"
          size="middle"
          loading={students.isFetching}
          dataSource={students.data?.items}
          scroll={{ x: 1000 }}
          rowSelection={can('students:export') || can('students:update') ? { selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]), preserveSelectedRowKeys: true } : undefined}
          pagination={{
            current: q.page,
            pageSize: q.pageSize,
            total: students.data?.total,
            showSizeChanger: true,
            pageSizeOptions: [25, 50, 100, 200],
            showTotal: (total) => ts('total', { count: total }),
            onChange: (page, pageSize) => setQ((cur) => ({ ...cur, page, pageSize })),
          }}
          columns={[
            { key: 'photo', width: 56, render: (_, r) => <StudentPhoto studentId={r.id} hasPhoto={r.hasPhoto} size={36} /> },
            { title: ts('studentId'), dataIndex: 'studentCode', width: 110 },
            {
              title: ts('name'),
              render: (_, r) => (
                <Link href={`/students/${r.id}`}>
                  <Typography.Text strong>{r.name}</Typography.Text>
                  {r.nameBn && <div style={{ fontSize: 12, color: '#888' }}>{r.nameBn}</div>}
                </Link>
              ),
            },
            {
              title: `${ts('class')} / ${ts('section')}`,
              render: (_, r) => `${r.enrollment.class.name} / ${r.enrollment.shift.name} / ${r.enrollment.section.name}`,
            },
            { title: ts('roll'), dataIndex: ['enrollment', 'roll'], width: 70 },
            { title: ts('group'), dataIndex: ['enrollment', 'group', 'name'] },
            {
              title: ts('category'),
              width: 190,
              render: (_, r) =>
                can('students:update') ? (
                  <CategorySelect
                    size="small"
                    value={r.enrollment.category?.id ?? null}
                    onChange={(categoryId) => setCategory.mutate({ studentIds: [r.id], categoryId })}
                  />
                ) : (
                  <>
                    {r.enrollment.category?.name} {r.enrollment.category?.feeExempt && <FeeFreeTag />}
                  </>
                ),
            },
            { title: ts('gender'), dataIndex: 'gender', width: 90, render: (v: string) => ts(`genders.${v}` as 'genders.MALE') },
            { title: ts('mobile'), render: (_, r) => r.guardianMobile ?? r.mobile },
            {
              title: ts('status'),
              dataIndex: 'isActive',
              width: 90,
              render: (v: boolean) => (v ? <Tag color="green">{t('common.active')}</Tag> : <Tag>{t('common.inactive')}</Tag>),
            },
            {
              title: t('common.actions'),
              key: 'actions',
              fixed: 'right',
              width: 130,
              render: (_, r) => (
                <Space>
                  <Tooltip title={ts('view')}>
                    <Link href={`/students/${r.id}`}>
                      <Button size="small" icon={<EyeOutlined />} />
                    </Link>
                  </Tooltip>
                  {can('students:update') &&
                    (r.isActive ? (
                      <Popconfirm title={ts('confirmDisable')} onConfirm={() => status.mutate({ id: r.id, isActive: false })}>
                        <Tooltip title={ts('disable')}>
                          <Button size="small" icon={<StopOutlined />} />
                        </Tooltip>
                      </Popconfirm>
                    ) : (
                      <Tooltip title={ts('enable')}>
                        <Button size="small" icon={<CheckCircleOutlined />} onClick={() => status.mutate({ id: r.id, isActive: true })} />
                      </Tooltip>
                    ))}
                  {can('students:delete') && (
                    <Popconfirm title={t('common.confirmDelete')} onConfirm={() => remove.mutate(r.id)}>
                      <Button size="small" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>
      {cardScope && <IdCardModal open onClose={() => setCardScope(null)} scope={cardScope} />}
      <Modal
        open={Boolean(categoryFor)}
        title={ts('setCategory', { count: categoryFor?.length ?? 0 })}
        onCancel={() => setCategoryFor(null)}
        onOk={() => categoryFor && setCategory.mutate({ studentIds: categoryFor, categoryId: newCategory })}
        confirmLoading={setCategory.isPending}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
      >
        <Typography.Paragraph type="secondary">{ts('setCategoryHelp')}</Typography.Paragraph>
        <CategorySelect value={newCategory} onChange={setNewCategory} placeholder={ts('noCategory')} />
      </Modal>
    </>
  );
}

export default function StudentsPage() {
  return (
    <RequirePermission permission="students:view">
      <StudentsContent />
    </RequirePermission>
  );
}

'use client';

import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { EXAM_KINDS, examSchema, shortCodeSchema } from '@school/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, Tabs, Tag } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { currentYearId, useAcademicOptions } from '@/lib/academic';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useExams, type ExamRow } from '@/lib/exam';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Schema = { safeParse: (v: unknown) => { success: boolean; error?: { issues: { path: (string | number)[]; message: string }[] } } };

function FormModal({ open, title, initial, schema, onClose, onSubmit, children }: {
  open: boolean;
  title: string;
  initial: Record<string, any>;
  schema?: Schema;
  onClose: () => void;
  onSubmit: (v: Record<string, any>) => Promise<unknown>;
  children: ReactNode;
}) {
  const tc = useTranslations('common');
  const [form] = Form.useForm();
  const [error, setError] = useState<string>();
  return (
    <Modal
      open={open}
      title={title}
      onCancel={onClose}
      okText={tc('save')}
      cancelText={tc('cancel')}
      destroyOnClose
      afterOpenChange={(o) => {
        if (o) {
          form.resetFields();
          form.setFieldsValue(initial);
          setError(undefined);
        }
      }}
      onOk={async () => {
        const v = form.getFieldsValue(true);
        const body = Object.fromEntries(Object.entries(v).map(([k, val]) => [k, dayjs.isDayjs(val) ? val.format('YYYY-MM-DD') : val]));
        const parsed = schema?.safeParse(body);
        if (parsed && !parsed.success) {
          form.setFields(parsed.error!.issues.map((i) => ({ name: String(i.path[0]), errors: [i.message] })));
          return;
        }
        try {
          await onSubmit(body);
          onClose();
        } catch (e) {
          if (e instanceof ApiError && e.errors) form.setFields(Object.entries(e.errors).map(([n, errors]) => ({ name: n, errors })));
          setError((e as Error).message);
        }
      }}
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Form form={form} layout="vertical" preserve={false}>
        {children}
      </Form>
    </Modal>
  );
}

function ExamsTab() {
  const t = useTranslations('exam');
  const tc = useTranslations('common');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const [yearId, setYearId] = useState<string>();
  useEffect(() => {
    if (opts && !yearId) setYearId(currentYearId(opts));
  }, [opts, yearId]);
  const { data, isFetching } = useExams(yearId);
  const [edit, setEdit] = useState<Partial<ExamRow> | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['exams'] });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/exams/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
    onError: (e) => message.error((e as Error).message, 6),
  });
  return (
    <>
      <Space style={{ marginBottom: 16 }}>
        <Select style={{ width: 110 }} value={yearId} onChange={setYearId} options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} />
        {can('exam:create') && <Button type="primary" icon={<PlusOutlined />} onClick={() => setEdit({ academicYearId: yearId, kind: 'OTHER', serial: (data?.length ?? 0) + 1 })}>{tc('add')}</Button>}
      </Space>
      <Table<ExamRow>
        rowKey="id"
        size="small"
        loading={isFetching}
        dataSource={data}
        pagination={false}
        columns={[
          { title: t('serial'), dataIndex: 'serial', width: 70 },
          { title: t('name'), dataIndex: 'name' },
          { title: t('nameBn'), dataIndex: 'nameBn' },
          { title: t('kind'), dataIndex: 'kind', render: (v: ExamRow['kind']) => <Tag color={v === 'GRAND_FINAL' ? 'purple' : undefined}>{t(`kinds.${v}`)}</Tag> },
          { title: t('startDate'), dataIndex: 'startDate' },
          { title: t('endDate'), dataIndex: 'endDate' },
          {
            key: 'a',
            width: 100,
            render: (_, r) => (
              <Space>
                {can('exam:update') && <Button size="small" icon={<EditOutlined />} onClick={() => setEdit(r)} />}
                {can('exam:delete') && (
                  <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}>
                    <Button size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                )}
              </Space>
            ),
          },
        ]}
      />
      <FormModal
        open={Boolean(edit)}
        title={t('exams')}
        schema={examSchema}
        initial={{ ...edit, startDate: edit?.startDate ? dayjs(edit.startDate) : undefined, endDate: edit?.endDate ? dayjs(edit.endDate) : undefined }}
        onClose={() => setEdit(null)}
        onSubmit={async (v) => {
          const body = { ...v, academicYearId: edit?.academicYearId ?? yearId };
          await (edit?.id ? api(`/exams/${edit.id}`, { method: 'PATCH', body }) : api('/exams', { method: 'POST', body }));
          refresh();
        }}
      >
        <Form.Item name="name" label={t('name')} required><Input /></Form.Item>
        <Form.Item name="nameBn" label={t('nameBn')}><Input /></Form.Item>
        <Space wrap>
          <Form.Item name="kind" label={t('kind')}><Select style={{ width: 170 }} options={EXAM_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) }))} /></Form.Item>
          <Form.Item name="serial" label={t('serial')}><InputNumber min={0} /></Form.Item>
          <Form.Item name="startDate" label={t('startDate')}><DatePicker /></Form.Item>
          <Form.Item name="endDate" label={t('endDate')}><DatePicker /></Form.Item>
        </Space>
      </FormModal>
    </>
  );
}

function ShortCodesTab() {
  const t = useTranslations('exam');
  const tc = useTranslations('common');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['exam', 'short-codes'], queryFn: () => api<any[]>('/exams/short-codes') });
  const [edit, setEdit] = useState<any | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['exam', 'short-codes'] });
  const remove = useMutation({ mutationFn: (id: string) => api(`/exams/short-codes/${id}`, { method: 'DELETE' }), onSuccess: refresh, onError: (e) => message.error((e as Error).message) });
  return (
    <>
      {can('exam:create') && <Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 16 }} onClick={() => setEdit({ serial: 0 })}>{tc('add')}</Button>}
      <Table rowKey="id" size="small" dataSource={data} pagination={false} columns={[
        { title: t('code'), dataIndex: 'code', width: 100 },
        { title: t('name'), dataIndex: 'name' },
        { title: t('serial'), dataIndex: 'serial', width: 80 },
        { key: 'a', width: 100, render: (_, r) => (
          <Space>
            {can('exam:update') && <Button size="small" icon={<EditOutlined />} onClick={() => setEdit(r)} />}
            {can('exam:delete') && <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}><Button size="small" danger icon={<DeleteOutlined />} /></Popconfirm>}
          </Space>
        ) },
      ]} />
      <FormModal
        open={Boolean(edit)}
        title={t('shortCodes')}
        schema={shortCodeSchema}
        initial={edit ?? {}}
        onClose={() => setEdit(null)}
        onSubmit={async (v) => {
          await (edit?.id ? api(`/exams/short-codes/${edit.id}`, { method: 'PATCH', body: v }) : api('/exams/short-codes', { method: 'POST', body: v }));
          refresh();
        }}
      >
        <Form.Item name="code" label={t('code')} required><Input maxLength={12} /></Form.Item>
        <Form.Item name="name" label={t('name')} required><Input /></Form.Item>
        <Form.Item name="serial" label={t('serial')}><InputNumber min={0} /></Form.Item>
      </FormModal>
    </>
  );
}

function GradeScaleTab() {
  const t = useTranslations('exam');
  const tc = useTranslations('common');
  const { can } = useAuth();
  const { message } = App.useApp();
  const { data, refetch } = useQuery({ queryKey: ['exam', 'grade-scale'], queryFn: () => api<{ name: string; ranges: any[] }>('/exams/grade-scale') });
  const [name, setName] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => {
    if (!data) return;
    setName(data.name);
    setRows(data.ranges.map((r, i) => ({ key: i, minPercent: r.min, maxPercent: r.max, letter: r.letter, gp: r.gp, remark: r.remark ?? '' })));
  }, [data]);
  const save = useMutation({
    mutationFn: () => api('/exams/grade-scale', { method: 'PUT', body: { name, ranges: rows } }),
    onSuccess: () => {
      message.success(tc('saved'));
      void refetch();
    },
    onError: (e) => {
      const err = e as ApiError;
      message.error(err.errors ? Object.values(err.errors).flat().join('; ') : err.message, 6);
    },
  });
  const set = (i: number, k: string, v: unknown) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const editable = can('exam:update');
  return (
    <Space direction="vertical" style={{ maxWidth: 720, width: '100%' }}>
      <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!editable} style={{ maxWidth: 300 }} />
      <Table size="small" rowKey="key" dataSource={rows} pagination={false} columns={[
        { title: t('min'), render: (_, r, i) => <InputNumber disabled={!editable} min={0} max={100} value={r.minPercent} onChange={(v) => set(i, 'minPercent', v)} /> },
        { title: t('max'), render: (_, r, i) => <InputNumber disabled={!editable} min={0} max={100} value={r.maxPercent} onChange={(v) => set(i, 'maxPercent', v)} /> },
        { title: t('letter'), render: (_, r, i) => <Input disabled={!editable} style={{ width: 70 }} value={r.letter} onChange={(e) => set(i, 'letter', e.target.value)} /> },
        { title: t('gp'), render: (_, r, i) => <InputNumber disabled={!editable} min={0} max={5} step={0.25} value={r.gp} onChange={(v) => set(i, 'gp', v)} /> },
        { title: t('remark'), render: (_, r, i) => <Input disabled={!editable} value={r.remark} onChange={(e) => set(i, 'remark', e.target.value)} /> },
        { key: 'x', width: 50, render: (_, __, i) => editable && <Button size="small" danger icon={<DeleteOutlined />} onClick={() => setRows((r) => r.filter((_, j) => j !== i))} /> },
      ]} />
      {editable && (
        <Space>
          <Button icon={<PlusOutlined />} onClick={() => setRows((r) => [...r, { key: Date.now(), minPercent: 0, maxPercent: 0, letter: '', gp: 0, remark: '' }])}>{t('addRow')}</Button>
          <Button type="primary" loading={save.isPending} onClick={() => save.mutate()}>{tc('save')}</Button>
        </Space>
      )}
    </Space>
  );
}

export default function ExamSettingsPage() {
  const t = useTranslations('exam');
  return (
    <RequirePermission permission="exam:view">
      <PageHeader title={t('title')} />
      <Card>
        <Tabs
          destroyInactiveTabPane
          items={[
            { key: 'exams', label: t('exams'), children: <ExamsTab /> },
            { key: 'codes', label: t('shortCodes'), children: <ShortCodesTab /> },
            { key: 'scale', label: t('gradeScale'), children: <GradeScaleTab /> },
          ]}
        />
      </Card>
    </RequirePermission>
  );
}

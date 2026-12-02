'use client';

import { DeleteOutlined, EditOutlined, KeyOutlined, PlusOutlined, UploadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Space, Switch, Table, Tabs, Tag, TimePicker, Typography, Upload } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { StudentPicker } from '@/components/student-picker';
import { api, ApiError } from '@/lib/api';

/* eslint-disable @typescript-eslint/no-explicit-any */
const BASE = '/attendance/settings';

function useCrud(key: string) {
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const tc = useTranslations('common');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['attendance', 'settings', key] });
  const remove = useMutation({
    mutationFn: (id: string) => api(`${BASE}/${key}/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      message.success(tc('deleted'));
      refresh();
    },
    onError: (e) => message.error((e as Error).message),
  });
  return { refresh, remove, message, tc };
}

/** Modal form used by every tab: AntD form + server validation errors on fields. */
function EditModal({ open, title, initial, onClose, onSubmit, children }: {
  open: boolean;
  title: string;
  initial: Record<string, any>;
  onClose: () => void;
  onSubmit: (values: Record<string, any>) => Promise<unknown>;
  children: ReactNode;
}) {
  const [form] = Form.useForm();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const tc = useTranslations('common');
  return (
    <Modal
      open={open}
      title={title}
      onCancel={onClose}
      destroyOnClose
      confirmLoading={saving}
      okText={tc('save')}
      cancelText={tc('cancel')}
      afterOpenChange={(o) => {
        if (o) {
          form.resetFields();
          form.setFieldsValue(initial);
          setError(undefined);
        }
      }}
      onOk={async () => {
        setSaving(true);
        try {
          await onSubmit(form.getFieldsValue(true));
          onClose();
        } catch (e) {
          if (e instanceof ApiError && e.errors) form.setFields(Object.entries(e.errors).map(([name, errors]) => ({ name, errors })));
          setError((e as Error).message);
        } finally {
          setSaving(false);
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

const fmtTime = (v: any) => (v ? dayjs(v).format('HH:mm') : undefined);
const fmtDate = (v: any) => (v ? dayjs(v).format('YYYY-MM-DD') : undefined);

function PeriodsTab() {
  const t = useTranslations('attendance.settings');
  const { refresh, remove, tc } = useCrud('periods');
  const { data } = useQuery({ queryKey: ['attendance', 'settings', 'periods'], queryFn: () => api<any[]>(`${BASE}/periods`) });
  const [edit, setEdit] = useState<any | null>(null);
  return (
    <>
      <Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 16 }} onClick={() => setEdit({})}>{tc('add')}</Button>
      <Table rowKey="id" size="small" dataSource={data} pagination={false} columns={[
        { title: t('name'), dataIndex: 'name' },
        { title: t('serial'), dataIndex: 'serial' },
        { title: t('start'), dataIndex: 'startTime' },
        { title: t('end'), dataIndex: 'endTime' },
        { key: 'a', width: 100, render: (_, r) => (
          <Space>
            <Button size="small" icon={<EditOutlined />} onClick={() => setEdit(r)} />
            <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}><Button size="small" danger icon={<DeleteOutlined />} /></Popconfirm>
          </Space>
        ) },
      ]} />
      <EditModal
        open={Boolean(edit)}
        title={t('periods')}
        initial={{ ...edit, startTime: edit?.startTime ? dayjs(edit.startTime, 'HH:mm') : undefined, endTime: edit?.endTime ? dayjs(edit.endTime, 'HH:mm') : undefined }}
        onClose={() => setEdit(null)}
        onSubmit={async (v) => {
          const body = { name: v.name, serial: v.serial ?? 0, startTime: fmtTime(v.startTime) ?? '', endTime: fmtTime(v.endTime) ?? '' };
          await (edit?.id ? api(`${BASE}/periods/${edit.id}`, { method: 'PATCH', body }) : api(`${BASE}/periods`, { method: 'POST', body }));
          refresh();
        }}
      >
        <Form.Item name="name" label={t('name')} required><Input /></Form.Item>
        <Form.Item name="serial" label={t('serial')}><InputNumber min={0} /></Form.Item>
        <Space>
          <Form.Item name="startTime" label={t('start')}><TimePicker format="HH:mm" /></Form.Item>
          <Form.Item name="endTime" label={t('end')}><TimePicker format="HH:mm" /></Form.Item>
        </Space>
      </EditModal>
    </>
  );
}

function TimesTab() {
  const t = useTranslations('attendance.settings');
  const { refresh } = useCrud('times');
  const { data } = useQuery({ queryKey: ['attendance', 'settings', 'times'], queryFn: () => api<any[]>(`${BASE}/times`) });
  const [edit, setEdit] = useState<any | null>(null);
  return (
    <>
      <Table rowKey={(r) => r.shift.id} size="small" dataSource={data} pagination={false} columns={[
        { title: t('shift'), dataIndex: ['shift', 'name'] },
        { title: t('inTime'), render: (_, r) => r.config?.inTime ?? <Typography.Text type="secondary">{t('notSet')}</Typography.Text> },
        { title: t('lateAfter'), render: (_, r) => r.config?.lateAfter },
        { title: t('outTime'), render: (_, r) => r.config?.outTime },
        { key: 'a', width: 70, render: (_, r) => <Button size="small" icon={<EditOutlined />} onClick={() => setEdit(r)} /> },
      ]} />
      <EditModal
        open={Boolean(edit)}
        title={`${t('times')}: ${edit?.shift?.name ?? ''}`}
        initial={edit?.config ? { inTime: dayjs(edit.config.inTime, 'HH:mm'), lateAfter: dayjs(edit.config.lateAfter, 'HH:mm'), outTime: dayjs(edit.config.outTime, 'HH:mm') } : {}}
        onClose={() => setEdit(null)}
        onSubmit={async (v) => {
          await api(`${BASE}/times`, { method: 'PUT', body: { shiftId: edit.shift.id, inTime: fmtTime(v.inTime), lateAfter: fmtTime(v.lateAfter), outTime: fmtTime(v.outTime) } });
          refresh();
        }}
      >
        <Space wrap>
          <Form.Item name="inTime" label={t('inTime')} required><TimePicker format="HH:mm" /></Form.Item>
          <Form.Item name="lateAfter" label={t('lateAfter')} required><TimePicker format="HH:mm" /></Form.Item>
          <Form.Item name="outTime" label={t('outTime')} required><TimePicker format="HH:mm" /></Form.Item>
        </Space>
      </EditModal>
    </>
  );
}

function HolidaysTab() {
  const t = useTranslations('attendance.settings');
  const { refresh, remove, tc } = useCrud('holidays');
  const [year, setYear] = useState(dayjs().format('YYYY'));
  const { data } = useQuery({ queryKey: ['attendance', 'settings', 'holidays', year], queryFn: () => api<any[]>(`${BASE}/holidays`, { query: { year } }) });
  const [edit, setEdit] = useState<any | null>(null);
  return (
    <>
      <Space style={{ marginBottom: 16 }}>
        <DatePicker picker="year" allowClear={false} value={dayjs(`${year}-01-01`)} onChange={(d) => d && setYear(d.format('YYYY'))} />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEdit({})}>{tc('add')}</Button>
      </Space>
      <Table rowKey="id" size="small" dataSource={data} pagination={false} columns={[
        { title: t('titleField'), dataIndex: 'title' },
        { title: t('fromDate'), dataIndex: 'fromDate', render: (v) => dayjs(v).format('DD MMM YYYY') },
        { title: t('toDate'), dataIndex: 'toDate', render: (v) => dayjs(v).format('DD MMM YYYY') },
        { key: 'a', width: 100, render: (_, r) => (
          <Space>
            <Button size="small" icon={<EditOutlined />} onClick={() => setEdit(r)} />
            <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}><Button size="small" danger icon={<DeleteOutlined />} /></Popconfirm>
          </Space>
        ) },
      ]} />
      <EditModal
        open={Boolean(edit)}
        title={t('holidays')}
        initial={edit?.id ? { title: edit.title, range: [dayjs(edit.fromDate), dayjs(edit.toDate)] } : {}}
        onClose={() => setEdit(null)}
        onSubmit={async (v) => {
          const body = { title: v.title, fromDate: fmtDate(v.range?.[0]), toDate: fmtDate(v.range?.[1]) };
          await (edit?.id ? api(`${BASE}/holidays/${edit.id}`, { method: 'PATCH', body }) : api(`${BASE}/holidays`, { method: 'POST', body }));
          refresh();
        }}
      >
        <Form.Item name="title" label={t('titleField')} required><Input /></Form.Item>
        <Form.Item name="range" label={`${t('fromDate')} – ${t('toDate')}`} required><DatePicker.RangePicker /></Form.Item>
      </EditModal>
    </>
  );
}

function DevicesTab() {
  const t = useTranslations('attendance.settings');
  const { refresh, remove, message, tc } = useCrud('devices');
  const { data } = useQuery({ queryKey: ['attendance', 'settings', 'devices'], queryFn: () => api<any[]>(`${BASE}/devices`) });
  const [edit, setEdit] = useState<any | null>(null);
  const [key, setKey] = useState<string>();
  const rotate = useMutation({
    mutationFn: (id: string) => api<{ apiKey: string }>(`${BASE}/devices/${id}/rotate-key`, { method: 'POST' }),
    onSuccess: (r) => setKey(r.apiKey),
    onError: (e) => message.error((e as Error).message),
  });
  return (
    <>
      <Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 16 }} onClick={() => setEdit({ isActive: true })}>{tc('add')}</Button>
      <Table rowKey="id" size="small" dataSource={data} pagination={false} scroll={{ x: 700 }} columns={[
        { title: t('name'), dataIndex: 'name' },
        { title: t('deviceCode'), dataIndex: 'deviceCode' },
        { title: 'Key', dataIndex: 'apiKeyHint', render: (v) => `••••${v}` },
        { title: t('active'), dataIndex: 'isActive', render: (v) => (v ? <Tag color="green">{tc('active')}</Tag> : <Tag>{tc('inactive')}</Tag>) },
        { title: t('lastSeen'), dataIndex: 'lastSeenAt', render: (v) => (v ? dayjs(v).format('DD MMM, HH:mm') : t('never')) },
        { key: 'a', width: 140, render: (_, r) => (
          <Space>
            <Button size="small" icon={<EditOutlined />} onClick={() => setEdit(r)} />
            <Popconfirm title={t('newKey')} onConfirm={() => rotate.mutate(r.id)}><Button size="small" icon={<KeyOutlined />} /></Popconfirm>
            <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}><Button size="small" danger icon={<DeleteOutlined />} /></Popconfirm>
          </Space>
        ) },
      ]} />
      <EditModal
        open={Boolean(edit)}
        title={t('devices')}
        initial={edit ?? {}}
        onClose={() => setEdit(null)}
        onSubmit={async (v) => {
          const body = { name: v.name, deviceCode: v.deviceCode, isActive: v.isActive ?? true };
          if (edit?.id) await api(`${BASE}/devices/${edit.id}`, { method: 'PATCH', body });
          else setKey((await api<{ apiKey: string }>(`${BASE}/devices`, { method: 'POST', body })).apiKey);
          refresh();
        }}
      >
        <Form.Item name="name" label={t('name')} required><Input /></Form.Item>
        <Form.Item name="deviceCode" label={t('deviceCode')} required><Input /></Form.Item>
        <Form.Item name="isActive" label={t('active')} valuePropName="checked"><Switch /></Form.Item>
      </EditModal>
      <Modal open={Boolean(key)} title={t('keyTitle')} onOk={() => setKey(undefined)} onCancel={() => setKey(undefined)} cancelButtonProps={{ style: { display: 'none' } }}>
        <Alert type="warning" showIcon message={t('keyHelp')} style={{ marginBottom: 16 }} />
        <Typography.Paragraph copyable code style={{ wordBreak: 'break-all' }}>{key}</Typography.Paragraph>
      </Modal>
    </>
  );
}

function MappingsTab() {
  const t = useTranslations('attendance.settings');
  const { refresh, remove, message, tc } = useCrud('mappings');
  const [search, setSearch] = useState('');
  const { data } = useQuery({ queryKey: ['attendance', 'settings', 'mappings', search], queryFn: () => api<any[]>(`${BASE}/mappings`, { query: { search } }) });
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <Input.Search allowClear placeholder={tc('search')} onSearch={setSearch} style={{ width: 220 }} />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setAdding(true)}>{tc('add')}</Button>
        <Upload
          accept=".xlsx,.csv"
          showUploadList={false}
          beforeUpload={async (f) => {
            const fd = new FormData();
            fd.append('file', f);
            try {
              const r = await api<{ saved: number; errors: unknown[] }>(`${BASE}/mappings/import`, { method: 'POST', body: fd });
              message.info(t('imported', { saved: r.saved, errors: r.errors.length }));
              refresh();
            } catch (e) {
              message.error((e as Error).message);
            }
            return false;
          }}
        >
          <Button icon={<UploadOutlined />}>{t('importExcel')}</Button>
        </Upload>
        <Typography.Text type="secondary">{t('importHelp')}</Typography.Text>
      </Space>
      <Table rowKey="id" size="small" dataSource={data} pagination={{ pageSize: 50, hideOnSinglePage: true }} columns={[
        { title: t('deviceUserId'), dataIndex: 'deviceUserId' },
        { title: t('student'), render: (_, r) => (r.student ? `${r.student.studentCode} · ${r.student.name}` : '—') },
        { key: 'a', width: 60, render: (_, r) => (
          <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}><Button size="small" danger icon={<DeleteOutlined />} /></Popconfirm>
        ) },
      ]} />
      <EditModal
        open={adding}
        title={t('mappings')}
        initial={{}}
        onClose={() => setAdding(false)}
        onSubmit={async (v) => {
          await api(`${BASE}/mappings`, { method: 'POST', body: { deviceUserId: v.deviceUserId, studentId: v.studentId } });
          refresh();
        }}
      >
        <Form.Item name="deviceUserId" label={t('deviceUserId')} required><Input /></Form.Item>
        <Form.Item name="studentId" label={t('student')} required><StudentPicker placeholder={t('findStudent')} /></Form.Item>
      </EditModal>
    </>
  );
}

function LeavesTab() {
  const t = useTranslations('attendance.settings');
  const { refresh, remove, tc } = useCrud('leaves');
  const { data } = useQuery({ queryKey: ['attendance', 'settings', 'leaves'], queryFn: () => api<any[]>(`${BASE}/leaves`) });
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 16 }} onClick={() => setAdding(true)}>{tc('add')}</Button>
      <Table rowKey="id" size="small" dataSource={data} pagination={{ pageSize: 50, hideOnSinglePage: true }} scroll={{ x: 600 }} columns={[
        { title: t('student'), render: (_, r) => (r.student ? `${r.student.studentCode} · ${r.student.name}` : '—') },
        { title: t('fromDate'), dataIndex: 'fromDate' },
        { title: t('toDate'), dataIndex: 'toDate' },
        { title: t('reason'), dataIndex: 'reason' },
        { key: 'a', width: 60, render: (_, r) => (
          <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}><Button size="small" danger icon={<DeleteOutlined />} /></Popconfirm>
        ) },
      ]} />
      <EditModal
        open={adding}
        title={t('leaves')}
        initial={{}}
        onClose={() => setAdding(false)}
        onSubmit={async (v) => {
          await api(`${BASE}/leaves`, { method: 'POST', body: { studentId: v.studentId, fromDate: fmtDate(v.range?.[0]), toDate: fmtDate(v.range?.[1]), reason: v.reason } });
          refresh();
        }}
      >
        <Form.Item name="studentId" label={t('student')} required><StudentPicker placeholder={t('findStudent')} /></Form.Item>
        <Form.Item name="range" label={`${t('fromDate')} – ${t('toDate')}`} required><DatePicker.RangePicker /></Form.Item>
        <Form.Item name="reason" label={t('reason')}><Input.TextArea rows={2} maxLength={300} /></Form.Item>
      </EditModal>
    </>
  );
}

export default function AttendanceSettingsPage() {
  const t = useTranslations('attendance.settings');
  return (
    <RequirePermission permission="attendance:settings">
      <PageHeader title={t('title')} />
      <Card>
        <Tabs
          destroyInactiveTabPane
          items={[
            { key: 'times', label: t('times'), children: <TimesTab /> },
            { key: 'holidays', label: t('holidays'), children: <HolidaysTab /> },
            { key: 'leaves', label: t('leaves'), children: <LeavesTab /> },
            { key: 'periods', label: t('periods'), children: <PeriodsTab /> },
            { key: 'devices', label: t('devices'), children: <DevicesTab /> },
            { key: 'mappings', label: t('mappings'), children: <MappingsTab /> },
          ]}
        />
      </Card>
    </RequirePermission>
  );
}

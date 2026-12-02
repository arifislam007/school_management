'use client';

import { DeleteOutlined, EditOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Table, Tabs, Tag, TimePicker, Typography } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { currentYearId, useAcademicOptions, useLocalName } from '@/lib/academic';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Period {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  isBreak: boolean;
  shiftId: string | null;
  serial: number;
}
interface Cell {
  subjectId?: string | null;
  teacherId?: string | null;
  room?: string | null;
}
interface Clash {
  day: string;
  periodId: string;
  kind: string;
  message: string;
}
const DAYS = ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI'] as const;

function useTeachers() {
  return useQuery({
    queryKey: ['routine', 'teachers'],
    queryFn: () => api<{ id: string; fullName: string }[]>('/routines/teachers'),
  });
}

function ClassRoutineTab() {
  const t = useTranslations('routine');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const { data: teachers } = useTeachers();
  const [yearId, setYearId] = useState<string>();
  const [sectionId, setSectionId] = useState<string>();
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const [clashes, setClashes] = useState<Clash[]>([]);

  useEffect(() => {
    if (opts && !yearId) setYearId(currentYearId(opts));
  }, [opts, yearId]);

  const grid = useQuery({
    queryKey: ['routine', 'class', yearId, sectionId],
    queryFn: () => api<any>('/routines/class', { query: { academicYearId: yearId, sectionId } }),
    enabled: Boolean(yearId && sectionId),
  });

  useEffect(() => {
    if (!grid.data) return;
    setClashes([]);
    setCells(Object.fromEntries(grid.data.slots.map((s: any) => [`${s.day}|${s.periodId}`, { subjectId: s.subjectId, teacherId: s.teacherId, room: s.room }])));
  }, [grid.data]);

  const body = () => ({
    academicYearId: yearId,
    sectionId,
    slots: Object.entries(cells)
      .filter(([, c]) => c.subjectId || c.teacherId || c.room)
      .map(([k, c]) => {
        const [day, periodId] = k.split('|');
        return { day, periodId, subjectId: c.subjectId ?? null, teacherId: c.teacherId ?? null, room: c.room || null };
      }),
  });

  const save = useMutation({
    mutationFn: () => api('/routines/class', { method: 'PUT', body: body() }),
    onSuccess: () => {
      setClashes([]);
      message.success(t('saved'));
      void queryClient.invalidateQueries({ queryKey: ['routine'] });
    },
    onError: (err) => {
      const e = err as ApiError & { clashes?: Clash[] };
      message.error(e.message);
    },
  });
  const check = useMutation({
    mutationFn: () => api<Clash[]>('/routines/class/check', { method: 'POST', body: body() }),
    onSuccess: (c) => {
      setClashes(c);
      if (!c.length) message.success(t('noClashes'));
    },
  });

  const clashAt = (day: string, periodId: string) => clashes.filter((c) => c.day === day && c.periodId === periodId);
  const set = (key: string, patch: Cell) => setCells((c) => ({ ...c, [key]: { ...c[key], ...patch } }));
  const editable = can('routine:update');
  const periods: Period[] = grid.data?.periods ?? [];

  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <Select style={{ width: 110 }} value={yearId} onChange={setYearId} options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} />
        <Select
          showSearch
          optionFilterProp="label"
          placeholder={t('section')}
          style={{ width: 260 }}
          value={sectionId}
          onChange={setSectionId}
          options={opts?.sections.map((s) => ({ value: s.id, label: s.label }))}
        />
        {grid.data && editable && (
          <>
            <Button onClick={() => check.mutate()} loading={check.isPending}>{t('check')}</Button>
            <Button type="primary" icon={<SaveOutlined />} onClick={() => save.mutate()} loading={save.isPending}>{t('save')}</Button>
          </>
        )}
      </Space>
      {clashes.length > 0 && <Alert type="error" showIcon message={t('clashes', { count: clashes.length })} style={{ marginBottom: 16 }} />}
      {grid.data && !periods.length && <Alert type="info" showIcon message={t('noPeriods')} />}
      {grid.data && periods.length > 0 && (
        <Table
          size="small"
          bordered
          rowKey="day"
          pagination={false}
          scroll={{ x: 'max-content' }}
          dataSource={DAYS.map((d) => ({ day: d }))}
          columns={[
            { title: '', dataIndex: 'day', fixed: 'left', width: 70, render: (d: string) => <Typography.Text strong>{t(`days.${d}` as 'days.SAT')}</Typography.Text> },
            ...periods.map((p) => ({
              key: p.id,
              width: p.isBreak ? 80 : 200,
              title: (
                <div style={{ textAlign: 'center' }}>
                  {p.name}
                  <div style={{ fontWeight: 400, fontSize: 11 }}>{p.startTime}–{p.endTime}</div>
                </div>
              ),
              onCell: (r: { day: string }) => ({ style: clashAt(r.day, p.id).length ? { background: '#fff1f0' } : p.isBreak ? { background: '#fafafa' } : {} }),
              render: (_: unknown, r: { day: string }) => {
                if (p.isBreak) return <Typography.Text type="secondary">{t('break')}</Typography.Text>;
                const key = `${r.day}|${p.id}`;
                const c = cells[key] ?? {};
                const issues = clashAt(r.day, p.id);
                return (
                  <Space direction="vertical" size={4} style={{ width: '100%' }}>
                    <Select
                      size="small"
                      allowClear
                      disabled={!editable}
                      placeholder={t('subject')}
                      style={{ width: '100%' }}
                      value={c.subjectId ?? undefined}
                      onChange={(v) => set(key, { subjectId: v ?? null })}
                      options={grid.data.subjects.map((s: any) => ({ value: s.id, label: `${s.code} ${s.name}${s.group ? ` (${s.group})` : ''}` }))}
                    />
                    <Select
                      size="small"
                      allowClear
                      showSearch
                      optionFilterProp="label"
                      disabled={!editable}
                      placeholder={t('teacher')}
                      style={{ width: '100%' }}
                      value={c.teacherId ?? undefined}
                      status={issues.some((i) => i.kind === 'teacher') ? 'error' : undefined}
                      onChange={(v) => set(key, { teacherId: v ?? null })}
                      options={(teachers ?? []).map((u) => ({ value: u.id, label: u.fullName }))}
                    />
                    <Input
                      size="small"
                      disabled={!editable}
                      placeholder={t('room')}
                      value={c.room ?? ''}
                      status={issues.some((i) => i.kind === 'room') ? 'error' : undefined}
                      onChange={(e) => set(key, { room: e.target.value })}
                    />
                    {issues.map((i) => (
                      <Typography.Text key={i.kind} type="danger" style={{ fontSize: 11 }}>{i.message}</Typography.Text>
                    ))}
                  </Space>
                );
              },
            })),
          ]}
        />
      )}
    </>
  );
}

function TeacherRoutineTab() {
  const t = useTranslations('routine');
  const { user } = useAuth();
  const { data: opts } = useAcademicOptions();
  const { data: teachers } = useTeachers();
  const [teacherId, setTeacherId] = useState<string | undefined>(user?.id);
  const yearId = currentYearId(opts);
  const q = useQuery({
    queryKey: ['routine', 'teacher', yearId, teacherId],
    queryFn: () => api<any>('/routines/teacher', { query: { academicYearId: yearId, teacherId } }),
    enabled: Boolean(yearId && teacherId),
  });
  const slotAt = (day: string, periodId: string) => q.data?.slots.find((s: any) => s.day === day && s.periodId === periodId);
  return (
    <>
      <Select
        showSearch
        optionFilterProp="label"
        style={{ width: 260, marginBottom: 16 }}
        value={teacherId}
        onChange={setTeacherId}
        options={(teachers ?? []).map((u) => ({ value: u.id, label: u.fullName }))}
      />
      {q.error && <Alert type="error" showIcon message={(q.error as Error).message} />}
      {q.data && (
        <Table
          size="small"
          bordered
          rowKey="day"
          pagination={false}
          scroll={{ x: 'max-content' }}
          dataSource={DAYS.map((d) => ({ day: d }))}
          columns={[
            { title: '', dataIndex: 'day', width: 70, render: (d: string) => <Typography.Text strong>{t(`days.${d}` as 'days.SAT')}</Typography.Text> },
            ...q.data.periods.map((p: Period) => ({
              key: p.id,
              title: `${p.name} (${p.startTime})`,
              render: (_: unknown, r: { day: string }) => {
                const s = slotAt(r.day, p.id);
                return s ? (
                  <>
                    <div>{s.subject ?? '—'}</div>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>{s.section}{s.room ? ` · ${s.room}` : ''}</Typography.Text>
                  </>
                ) : null;
              },
            })),
          ]}
        />
      )}
    </>
  );
}

function PeriodsTab() {
  const t = useTranslations('routine');
  const tc = useTranslations('common');
  const name = useLocalName();
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const { data } = useQuery({ queryKey: ['routine', 'periods'], queryFn: () => api<Period[]>('/routines/periods') });
  const [form] = Form.useForm();
  const [edit, setEdit] = useState<Partial<Period> | null>(null);
  const [error, setError] = useState<string>();
  const shiftName = useMemo(() => new Map((opts?.shifts ?? []).map((s) => [s.id, name(s)])), [opts, name]);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['routine'] });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/routines/periods/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
    onError: (e) => message.error((e as Error).message),
  });

  const submit = async () => {
    const v = form.getFieldsValue(true);
    const body = {
      shiftId: v.shiftId ?? null,
      name: v.name,
      serial: v.serial ?? 0,
      startTime: v.startTime ? dayjs(v.startTime).format('HH:mm') : '',
      endTime: v.endTime ? dayjs(v.endTime).format('HH:mm') : '',
      isBreak: Boolean(v.isBreak),
    };
    try {
      await (edit?.id ? api(`/routines/periods/${edit.id}`, { method: 'PATCH', body }) : api('/routines/periods', { method: 'POST', body }));
      setEdit(null);
      refresh();
    } catch (e) {
      if (e instanceof ApiError && e.errors) form.setFields(Object.entries(e.errors).map(([n, errors]) => ({ name: n, errors })));
      setError((e as Error).message);
    }
  };

  return (
    <>
      {can('routine:create') && (
        <Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 16 }} onClick={() => { setError(undefined); setEdit({}); }}>
          {tc('add')}
        </Button>
      )}
      <Table<Period>
        rowKey="id"
        size="small"
        dataSource={data}
        pagination={false}
        columns={[
          { title: t('name'), dataIndex: 'name', render: (v, r) => <>{v} {r.isBreak && <Tag>{t('break')}</Tag>}</> },
          { title: t('shift'), dataIndex: 'shiftId', render: (v) => (v ? shiftName.get(v) : t('allShifts')) },
          { title: t('start'), dataIndex: 'startTime' },
          { title: t('end'), dataIndex: 'endTime' },
          {
            key: 'a',
            width: 100,
            render: (_, r) => (
              <Space>
                {can('routine:update') && <Button size="small" icon={<EditOutlined />} onClick={() => { setError(undefined); setEdit(r); }} />}
                {can('routine:delete') && (
                  <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}>
                    <Button size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                )}
              </Space>
            ),
          },
        ]}
      />
      <Modal
        open={Boolean(edit)}
        title={t('period')}
        onCancel={() => setEdit(null)}
        onOk={submit}
        okText={tc('save')}
        cancelText={tc('cancel')}
        destroyOnClose
        afterOpenChange={(o) => {
          if (!o) return;
          form.resetFields();
          form.setFieldsValue({
            ...edit,
            startTime: edit?.startTime ? dayjs(edit.startTime, 'HH:mm') : undefined,
            endTime: edit?.endTime ? dayjs(edit.endTime, 'HH:mm') : undefined,
          });
        }}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="name" label={t('name')} required><Input /></Form.Item>
          <Form.Item name="shiftId" label={t('shift')}>
            <Select allowClear placeholder={t('allShifts')} options={opts?.shifts.map((s) => ({ value: s.id, label: name(s) }))} />
          </Form.Item>
          <Space wrap>
            <Form.Item name="startTime" label={t('start')} required><TimePicker format="HH:mm" minuteStep={5} /></Form.Item>
            <Form.Item name="endTime" label={t('end')} required><TimePicker format="HH:mm" minuteStep={5} /></Form.Item>
            <Form.Item name="serial" label="#"><InputNumber min={0} /></Form.Item>
            <Form.Item name="isBreak" label={t('break')} valuePropName="checked"><Switch /></Form.Item>
          </Space>
        </Form>
      </Modal>
    </>
  );
}

export default function RoutinePage() {
  const t = useTranslations('routine');
  return (
    <RequirePermission permission="routine:view">
      <PageHeader title={t('title')} />
      <Card>
        <Tabs
          destroyInactiveTabPane
          items={[
            { key: 'class', label: t('classTab'), children: <ClassRoutineTab /> },
            { key: 'teacher', label: t('teacherTab'), children: <TeacherRoutineTab /> },
            { key: 'periods', label: t('periodsTab'), children: <PeriodsTab /> },
          ]}
        />
      </Card>
    </RequirePermission>
  );
}

'use client';

import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { specialExamSchema } from '@school/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Checkbox, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, Tabs, Tag } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { currentYearId, useAcademicOptions, useLocalName } from '@/lib/academic';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/* eslint-disable @typescript-eslint/no-explicit-any */

function MarksTab({ exam }: { exam: any }) {
  const t = useTranslations('exam');
  const tc = useTranslations('common');
  const { message } = App.useApp();
  const { data: opts } = useAcademicOptions();
  const [sectionId, setSectionId] = useState<string>();
  const [cells, setCells] = useState<Record<string, { obtained: number | null; isAbsent: boolean }>>({});
  const grid = useQuery({
    queryKey: ['special', 'marks', exam.id, sectionId],
    queryFn: () => api<any>(`/special-exams/${exam.id}/marks`, { query: { sectionId } }),
    enabled: Boolean(sectionId),
  });
  useEffect(() => {
    if (!grid.data) return;
    const next: typeof cells = {};
    for (const s of grid.data.students) for (const sub of grid.data.subjects) next[`${s.studentId}|${sub.id}`] = s.marks[sub.id] ?? { obtained: null, isAbsent: false };
    setCells(next);
  }, [grid.data]);
  const save = useMutation({
    mutationFn: () =>
      api(`/special-exams/${exam.id}/marks`, {
        method: 'PUT',
        body: { sectionId, marks: Object.entries(cells).map(([k, c]) => { const [studentId, subjectId] = k.split('|'); return { studentId, subjectId, ...c }; }) },
      }),
    onSuccess: () => message.success(tc('saved')),
    onError: (e) => message.error((e as Error).message, 6),
  });
  return (
    <>
      <Select placeholder={t('section')} style={{ width: 240, marginBottom: 16 }} value={sectionId} onChange={setSectionId} options={opts?.sections.filter((s) => s.classId === exam.classId).map((s) => ({ value: s.id, label: s.label }))} />
      {grid.error && <Alert type="error" showIcon message={(grid.error as Error).message} />}
      {grid.data && (
        <>
          <Table size="small" rowKey="studentId" dataSource={grid.data.students} pagination={false} scroll={{ x: 'max-content' }} columns={[
            { title: '#', dataIndex: 'roll', width: 50 },
            { title: t('name'), dataIndex: 'name', width: 200 },
            ...grid.data.subjects.map((sub: any) => ({
              key: sub.id,
              title: `${sub.code} (${exam.fullMark})`,
              render: (_: unknown, s: any) => {
                const k = `${s.studentId}|${sub.id}`;
                const c = cells[k] ?? { obtained: null, isAbsent: false };
                return (
                  <Space size={4}>
                    <InputNumber size="small" min={0} max={exam.fullMark} disabled={c.isAbsent} style={{ width: 70 }} value={c.obtained} onChange={(v) => setCells((x) => ({ ...x, [k]: { ...c, obtained: v === null ? null : Number(v) } }))} />
                    <Checkbox checked={c.isAbsent} onChange={(e) => setCells((x) => ({ ...x, [k]: { obtained: null, isAbsent: e.target.checked } }))} />
                  </Space>
                );
              },
            })),
          ]} />
          <Button type="primary" style={{ marginTop: 16 }} loading={save.isPending} onClick={() => save.mutate()}>{t('saveMarks')}</Button>
        </>
      )}
    </>
  );
}

function ResultsTab({ exam }: { exam: any }) {
  const t = useTranslations('exam');
  const { data } = useQuery({ queryKey: ['special', 'results', exam.id], queryFn: () => api<any>(`/special-exams/${exam.id}/results`) });
  return (
    <Table size="small" rowKey="studentId" dataSource={data?.rows} pagination={false} scroll={{ x: 'max-content' }} columns={[
      { title: t('position'), dataIndex: 'position', width: 70 },
      { title: '#', dataIndex: 'roll', width: 50 },
      { title: t('name'), dataIndex: 'name' },
      ...(data?.subjects ?? []).map((sub: any, i: number) => ({
        key: sub.id,
        title: sub.code,
        render: (_: unknown, r: any) => {
          const m = r.subjects[i];
          return m.absent ? 'Abs' : m.obtained === null ? '—' : <span style={{ color: m.passed ? undefined : '#ff4d4f' }}>{m.obtained}</span>;
        },
      })),
      { title: t('total'), dataIndex: 'total', width: 80 },
      { title: t('status'), dataIndex: 'passed', width: 90, render: (v: boolean) => (v ? <Tag color="green">{t('passed')}</Tag> : <Tag color="red">{t('failed')}</Tag>) },
    ]} />
  );
}

export default function SpecialExamPage() {
  const t = useTranslations('exam');
  const tc = useTranslations('common');
  const ts = useTranslations('students');
  const name = useLocalName();
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const [yearId, setYearId] = useState<string>();
  const [active, setActive] = useState<any>();
  const [edit, setEdit] = useState<any | null>(null);
  const [form] = Form.useForm();
  const [error, setError] = useState<string>();
  const classId = Form.useWatch('classId', form);
  useEffect(() => {
    if (opts && !yearId) setYearId(currentYearId(opts));
  }, [opts, yearId]);
  const { data: list } = useQuery({ queryKey: ['special', 'list', yearId], queryFn: () => api<any[]>('/special-exams', { query: { academicYearId: yearId } }), enabled: Boolean(yearId) });
  const { data: subjects } = useQuery({ queryKey: ['setup', 'subjects', { classId }], queryFn: () => api<any[]>('/academic/setup/subjects', { query: { classId } }), enabled: Boolean(classId) });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['special'] });
  const remove = useMutation({ mutationFn: (id: string) => api(`/special-exams/${id}`, { method: 'DELETE' }), onSuccess: refresh });

  if (active) {
    return (
      <RequirePermission permission="special_exam:view">
        <PageHeader title={`${t('special')}: ${active.name}`} extra={<Button onClick={() => setActive(undefined)}>{ts('back')}</Button>} />
        <Card>
          <Tabs destroyInactiveTabPane items={[
            ...(can('special_exam:mark_entry') ? [{ key: 'marks', label: t('marks'), children: <MarksTab exam={active} /> }] : []),
            { key: 'results', label: t('results'), children: <ResultsTab exam={active} /> },
          ]} />
        </Card>
      </RequirePermission>
    );
  }

  return (
    <RequirePermission permission="special_exam:view">
      <PageHeader title={t('special')} />
      <Card>
        <Space style={{ marginBottom: 16 }}>
          <Select style={{ width: 100 }} value={yearId} onChange={setYearId} options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} />
          {can('special_exam:create') && <Button type="primary" icon={<PlusOutlined />} onClick={() => { setError(undefined); setEdit({ academicYearId: yearId, fullMark: 100, passMark: 33, subjectIds: [] }); }}>{tc('add')}</Button>}
        </Space>
        <Table rowKey="id" size="small" dataSource={list} pagination={false} onRow={(r) => ({ onDoubleClick: () => setActive(r) })} columns={[
          { title: t('name'), dataIndex: 'name', render: (v, r) => <a onClick={() => setActive(r)}>{v}</a> },
          { title: t('class'), dataIndex: 'classId', render: (v) => name(opts?.classes.find((c) => c.id === v)) },
          { title: t('fullMarkField'), dataIndex: 'fullMark' },
          { title: t('passMarkField'), dataIndex: 'passMark' },
          { title: t('examDate'), dataIndex: 'examDate' },
          { key: 'a', width: 100, render: (_, r) => (
            <Space>
              {can('special_exam:update') && <Button size="small" icon={<EditOutlined />} onClick={() => { setError(undefined); setEdit(r); }} />}
              {can('special_exam:delete') && <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}><Button size="small" danger icon={<DeleteOutlined />} /></Popconfirm>}
            </Space>
          ) },
        ]} />
      </Card>
      <Modal
        open={Boolean(edit)}
        title={t('special')}
        onCancel={() => setEdit(null)}
        okText={tc('save')}
        destroyOnClose
        afterOpenChange={(o) => { if (o) { form.resetFields(); form.setFieldsValue({ ...edit, examDate: edit?.examDate ? dayjs(edit.examDate) : undefined }); } }}
        onOk={async () => {
          const v = form.getFieldsValue(true);
          const body = { ...v, academicYearId: edit?.academicYearId ?? yearId, examDate: v.examDate ? dayjs(v.examDate).format('YYYY-MM-DD') : undefined };
          const parsed = specialExamSchema.safeParse(body);
          if (!parsed.success) {
            form.setFields(parsed.error.issues.map((i) => ({ name: String(i.path[0]), errors: [i.message] })));
            return;
          }
          try {
            await (edit?.id ? api(`/special-exams/${edit.id}`, { method: 'PATCH', body }) : api('/special-exams', { method: 'POST', body }));
            message.success(tc('saved'));
            setEdit(null);
            refresh();
          } catch (e) {
            if (e instanceof ApiError && e.errors) form.setFields(Object.entries(e.errors).map(([n, errors]) => ({ name: n, errors })));
            setError((e as Error).message);
          }
        }}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="name" label={t('name')} required><Input /></Form.Item>
          <Form.Item name="classId" label={t('class')} required><Select options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} /></Form.Item>
          <Form.Item name="subjectIds" label={t('subjects')} required><Select mode="multiple" options={subjects?.map((s) => ({ value: s.id, label: `${s.code} ${s.name}` }))} /></Form.Item>
          <Space wrap>
            <Form.Item name="fullMark" label={t('fullMarkField')} required><InputNumber min={1} /></Form.Item>
            <Form.Item name="passMark" label={t('passMarkField')} required><InputNumber min={0} /></Form.Item>
            <Form.Item name="examDate" label={t('examDate')}><DatePicker /></Form.Item>
          </Space>
        </Form>
      </Modal>
    </RequirePermission>
  );
}

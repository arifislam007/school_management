'use client';

import { CopyOutlined, DeleteOutlined, PlusOutlined, PrinterOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Checkbox, DatePicker, Empty, Form, Input, InputNumber, Modal, Select, Space, Switch, Table, Tabs, Tag, TimePicker, Typography } from 'antd';
import dayjs from 'dayjs';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { useAcademicOptions, useLocalName } from '@/lib/academic';
import { api, apiBlob, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ExamPicker, useExams, type ExamPick } from '@/lib/exam';
import { useJobStartedNotice } from '@/lib/jobs';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Part {
  shortCodeId: string;
  totalMark: number;
  passMark: number;
  acceptance: number;
}
interface SubjectCfg {
  subjectId: string;
  code: string;
  name: string;
  type: string;
  group: string | null;
  included: boolean;
  serial: number;
  parts: Part[];
}

const errorText = (e: unknown) => {
  const err = e as ApiError;
  return err.errors ? `${err.message}: ${Object.values(err.errors).flat().join('; ')}` : err.message;
};

function SubjectsTab({ pick }: { pick: Required<Pick<ExamPick, 'examId' | 'classId'>> & ExamPick }) {
  const t = useTranslations('exam');
  const tc = useTranslations('common');
  const name = useLocalName();
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const { data } = useQuery({
    queryKey: ['exam', 'config', pick.examId, pick.classId],
    queryFn: () => api<{ shortCodes: { id: string; code: string }[]; subjects: SubjectCfg[] }>(`/exams/${pick.examId}/config`, { query: { classId: pick.classId } }),
  });
  const [rows, setRows] = useState<SubjectCfg[]>([]);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyTo, setCopyTo] = useState<string[]>([]);
  useEffect(() => {
    if (data) setRows(data.subjects);
  }, [data]);
  const editable = can('exam:update');
  const defaultParts = (): Part[] => {
    const cq = data?.shortCodes.find((c) => c.code === 'CQ');
    const mcq = data?.shortCodes.find((c) => c.code === 'MCQ');
    return [cq && { shortCodeId: cq.id, totalMark: 70, passMark: 23, acceptance: 100 }, mcq && { shortCodeId: mcq.id, totalMark: 30, passMark: 10, acceptance: 100 }].filter(Boolean) as Part[];
  };
  const set = (i: number, patch: Partial<SubjectCfg>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const setPart = (i: number, p: number, patch: Partial<Part>) => set(i, { parts: rows[i].parts.map((x, k) => (k === p ? { ...x, ...patch } : x)) });

  const save = useMutation({
    mutationFn: () =>
      api(`/exams/${pick.examId}/config`, {
        method: 'PUT',
        body: { classId: pick.classId, subjects: rows.filter((r) => r.included).map((r) => ({ subjectId: r.subjectId, serial: r.serial, parts: r.parts })) },
      }),
    onSuccess: () => {
      message.success(tc('saved'));
      void queryClient.invalidateQueries({ queryKey: ['exam', 'config'] });
    },
    onError: (e) => message.error(errorText(e), 8),
  });
  const copy = useMutation({
    mutationFn: () => api<{ copied: number }>(`/exams/${pick.examId}/config/copy`, { method: 'POST', body: { fromClassId: pick.classId, toClassIds: copyTo } }),
    onSuccess: (r) => {
      message.success(t('copied', { count: r.copied }));
      setCopyOpen(false);
    },
    onError: (e) => message.error(errorText(e), 8),
  });

  return (
    <>
      <Table<SubjectCfg>
        size="small"
        rowKey="subjectId"
        dataSource={rows}
        pagination={false}
        scroll={{ x: 900 }}
        columns={[
          {
            title: t('include'),
            width: 70,
            render: (_, r, i) => (
              <Checkbox disabled={!editable} checked={r.included} onChange={(e) => set(i, { included: e.target.checked, parts: e.target.checked && !r.parts.length ? defaultParts() : r.parts })} />
            ),
          },
          {
            title: t('subject'),
            render: (_, r) => (
              <>
                {r.code} {r.name} {r.group && <Tag>{r.group}</Tag>} {r.type === 'OPTIONAL' && <Tag color="purple">{t('fourthTag')}</Tag>}
              </>
            ),
          },
          { title: t('serial'), width: 80, render: (_, r, i) => <InputNumber size="small" disabled={!editable || !r.included} min={0} value={r.serial} onChange={(v) => set(i, { serial: v ?? 0 })} /> },
          {
            title: t('parts'),
            render: (_, r, i) =>
              r.included && (
                <Space direction="vertical" size={4}>
                  {r.parts.length > 0 && (
                    <Space size={4} style={{ fontSize: 11, color: '#888' }}>
                      <span style={{ width: 80, display: 'inline-block' }}>{t('partCode')}</span>
                      <span style={{ width: 70, display: 'inline-block' }}>{t('partTotal')}</span>
                      <span style={{ width: 70, display: 'inline-block' }}>{t('partPass')}</span>
                      <span style={{ width: 70, display: 'inline-block' }}>{t('partCounts')}</span>
                    </Space>
                  )}
                  {r.parts.map((p, k) => (
                    <Space key={k} size={4}>
                      <Select size="small" disabled={!editable} style={{ width: 80 }} value={p.shortCodeId} onChange={(v) => setPart(i, k, { shortCodeId: v })} options={data?.shortCodes.map((c) => ({ value: c.id, label: c.code }))} />
                      <InputNumber size="small" disabled={!editable} min={1} style={{ width: 70 }} value={p.totalMark} onChange={(v) => setPart(i, k, { totalMark: v ?? 0 })} />
                      <InputNumber size="small" disabled={!editable} min={0} style={{ width: 70 }} value={p.passMark} onChange={(v) => setPart(i, k, { passMark: v ?? 0 })} />
                      <InputNumber size="small" disabled={!editable} min={1} max={100} style={{ width: 70 }} value={p.acceptance} onChange={(v) => setPart(i, k, { acceptance: v ?? 100 })} />
                      {editable && <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => set(i, { parts: r.parts.filter((_, j) => j !== k) })} />}
                    </Space>
                  ))}
                  {editable && (
                    <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => set(i, { parts: [...r.parts, { shortCodeId: data?.shortCodes[0]?.id ?? '', totalMark: 25, passMark: 8, acceptance: 100 }] })}>
                      {t('addPart')}
                    </Button>
                  )}
                </Space>
              ),
          },
        ]}
      />
      {editable && (
        <Space style={{ marginTop: 16 }}>
          <Button type="primary" loading={save.isPending} onClick={() => save.mutate()}>{tc('save')}</Button>
          <Button icon={<CopyOutlined />} onClick={() => setCopyOpen(true)}>{t('copyTo')}</Button>
        </Space>
      )}
      <Modal open={copyOpen} title={t('copyTo')} onCancel={() => setCopyOpen(false)} onOk={() => copy.mutate()} confirmLoading={copy.isPending} okButtonProps={{ disabled: !copyTo.length }}>
        <Select mode="multiple" style={{ width: '100%' }} value={copyTo} onChange={setCopyTo} options={opts?.classes.filter((c) => c.id !== pick.classId).map((c) => ({ value: c.id, label: name(c) }))} />
      </Modal>
    </>
  );
}

function WeightsTab({ examId, yearId }: { examId: string; yearId?: string }) {
  const t = useTranslations('exam');
  const tc = useTranslations('common');
  const name = useLocalName();
  const { message } = App.useApp();
  const { data: exams } = useExams(yearId);
  const { data } = useQuery({ queryKey: ['exam', 'weights', examId], queryFn: () => api<{ sourceExamId: string; percent: number }[]>(`/exams/${examId}/weights`) });
  const [rows, setRows] = useState<{ sourceExamId?: string; percent: number }[]>([]);
  useEffect(() => {
    if (data) setRows(data.length ? data : [{ percent: 100 }]);
  }, [data]);
  const sum = rows.reduce((t2, r) => t2 + (r.percent || 0), 0);
  const save = useMutation({
    mutationFn: () => api(`/exams/${examId}/weights`, { method: 'PUT', body: { weights: rows } }),
    onSuccess: () => message.success(tc('saved')),
    onError: (e) => message.error(errorText(e), 8),
  });
  return (
    <Space direction="vertical" style={{ maxWidth: 520 }}>
      <Typography.Paragraph type="secondary">{t('weightsHelp')}</Typography.Paragraph>
      {rows.map((r, i) => (
        <Space key={i}>
          <Select style={{ width: 220 }} value={r.sourceExamId} onChange={(v) => setRows((x) => x.map((y, j) => (j === i ? { ...y, sourceExamId: v } : y)))} options={exams?.filter((e) => e.kind !== 'GRAND_FINAL').map((e) => ({ value: e.id, label: name(e) }))} />
          <InputNumber min={1} max={100} addonAfter="%" value={r.percent} onChange={(v) => setRows((x) => x.map((y, j) => (j === i ? { ...y, percent: v ?? 0 } : y)))} />
          <Button danger type="text" icon={<DeleteOutlined />} onClick={() => setRows((x) => x.filter((_, j) => j !== i))} />
        </Space>
      ))}
      <Space>
        <Button icon={<PlusOutlined />} onClick={() => setRows((x) => [...x, { percent: 0 }])}>{t('addRow')}</Button>
        <Tag color={Math.abs(sum - 100) < 0.01 ? 'green' : 'red'}>{sum}%</Tag>
        <Button type="primary" loading={save.isPending} onClick={() => save.mutate()}>{tc('save')}</Button>
      </Space>
    </Space>
  );
}

function RoutineTab({ examId, classId, subjects }: { examId: string; classId: string; subjects: SubjectCfg[] }) {
  const t = useTranslations('exam');
  const tc = useTranslations('common');
  const { message } = App.useApp();
  const { data } = useQuery({ queryKey: ['exam', 'routine', examId, classId], queryFn: () => api<any[]>(`/exams/${examId}/routine`, { query: { classId } }) });
  const [rows, setRows] = useState<Record<string, { date?: string; startTime?: string; endTime?: string; room?: string }>>({});
  useEffect(() => {
    if (data) setRows(Object.fromEntries(data.map((r) => [r.subjectId, { date: r.date, startTime: r.startTime, endTime: r.endTime, room: r.room ?? '' }])));
  }, [data]);
  const included = subjects.filter((s) => s.included);
  const save = useMutation({
    mutationFn: () =>
      api(`/exams/${examId}/routine`, {
        method: 'PUT',
        body: { classId, items: Object.entries(rows).filter(([, r]) => r.date && r.startTime && r.endTime).map(([subjectId, r]) => ({ subjectId, ...r })) },
      }),
    onSuccess: () => message.success(tc('saved')),
    onError: (e) => message.error(errorText(e), 8),
  });
  const set = (id: string, patch: object) => setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }));
  if (!included.length) return <Empty description={t('parts')} />;
  return (
    <>
      <Table size="small" rowKey="subjectId" dataSource={included} pagination={false} scroll={{ x: 700 }} columns={[
        { title: t('subject'), render: (_, s) => `${s.code} ${s.name}` },
        { title: t('date'), render: (_, s) => <DatePicker size="small" value={rows[s.subjectId]?.date ? dayjs(rows[s.subjectId].date) : null} onChange={(d) => set(s.subjectId, { date: d?.format('YYYY-MM-DD') })} /> },
        { title: t('start'), render: (_, s) => <TimePicker size="small" format="HH:mm" minuteStep={5} value={rows[s.subjectId]?.startTime ? dayjs(rows[s.subjectId].startTime, 'HH:mm') : null} onChange={(d) => set(s.subjectId, { startTime: d?.format('HH:mm') })} /> },
        { title: t('end'), render: (_, s) => <TimePicker size="small" format="HH:mm" minuteStep={5} value={rows[s.subjectId]?.endTime ? dayjs(rows[s.subjectId].endTime, 'HH:mm') : null} onChange={(d) => set(s.subjectId, { endTime: d?.format('HH:mm') })} /> },
        { title: t('room'), render: (_, s) => <Input size="small" style={{ width: 90 }} value={rows[s.subjectId]?.room} onChange={(e) => set(s.subjectId, { room: e.target.value })} /> },
      ]} />
      <Button type="primary" style={{ marginTop: 16 }} loading={save.isPending} onClick={() => save.mutate()}>{tc('save')}</Button>
    </>
  );
}

/** Prints admit cards: a whole class, one section, or one student. */
function AdmitPrint({ examId, yearId, classId }: { examId: string; yearId?: string; classId?: string }) {
  const t = useTranslations('exam');
  const locale = useLocale();
  const { can } = useAuth();
  const { message } = App.useApp();
  const notify = useJobStartedNotice();
  const { data: opts } = useAcademicOptions();
  const [sectionId, setSectionId] = useState<string>();
  const [studentId, setStudentId] = useState<string>();
  const [lang, setLang] = useState(locale === 'bn' ? 'bn' : 'en');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setSectionId(undefined);
    setStudentId(undefined);
  }, [classId]);
  const students = useQuery({
    queryKey: ['students', 'admit', yearId, classId, sectionId],
    queryFn: () => api<{ items: { id: string; name: string; enrollment: { roll: number; section: { name: string } } }[] }>('/students', { query: { academicYearId: yearId, classId, sectionId, pageSize: 200, isActive: true } }),
    enabled: Boolean(classId && can('students:view')),
  });
  if (!classId) return <Alert type="info" showIcon message={t('admitChooseClass')} />;
  const run = async () => {
    setBusy(true);
    try {
      if (studentId) {
        const blob = await apiBlob(`/exams/${examId}/pdf?kind=admit-cards&studentId=${studentId}&lang=${lang}`);
        window.open(URL.createObjectURL(blob), '_blank', 'noopener');
      } else {
        await api('/exams/pdf/export', { method: 'POST', body: { examId, kind: 'admit-cards', classId, sectionId, lang } });
        notify();
      }
    } catch (e) {
      message.error((e as Error).message, 8);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Typography.Title level={5} style={{ margin: 0 }}>{t('admitPrint')}</Typography.Title>
      <Typography.Text type="secondary">{t('admitPrintHelp')}</Typography.Text>
      <Space wrap>
        <Select allowClear style={{ width: 220 }} placeholder={t('admitAllSections')} value={sectionId} onChange={(v) => { setSectionId(v); setStudentId(undefined); }} options={opts?.sections.filter((s) => s.classId === classId).map((s) => ({ value: s.id, label: s.label }))} />
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          style={{ width: 260 }}
          placeholder={t('admitAllStudents')}
          value={studentId}
          onChange={setStudentId}
          options={students.data?.items.map((s) => ({ value: s.id, label: `${s.enrollment.section.name} · ${s.enrollment.roll} · ${s.name}` }))}
        />
        <Select style={{ width: 110 }} value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'bn', label: 'বাংলা' }]} />
        <Button type="primary" icon={<PrinterOutlined />} loading={busy} disabled={studentId ? !can('exam:view') : !can('exam:export')} onClick={run}>
          {studentId ? t('pdfOpen') : t('pdfExport')}
        </Button>
      </Space>
    </Space>
  );
}

function AdmitTab({ examId }: { examId: string }) {
  const t = useTranslations('exam');
  const tc = useTranslations('common');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: exams } = useQuery({ queryKey: ['exams'], queryFn: () => api<any[]>('/exams') });
  const exam = exams?.find((e) => e.id === examId);
  const [form] = Form.useForm();
  useEffect(() => {
    if (exam) form.setFieldsValue({ admitInstructions: exam.admitInstructions ?? '', admitOpen: exam.admitOpen });
  }, [exam, form]);
  const save = useMutation({
    mutationFn: (v: any) => api(`/exams/${examId}/admit`, { method: 'PUT', body: v }),
    onSuccess: () => {
      message.success(tc('saved'));
      void queryClient.invalidateQueries({ queryKey: ['exams'] });
    },
  });
  return (
    <Form form={form} layout="vertical" style={{ maxWidth: 640 }} onFinish={(v) => save.mutate(v)}>
      <Form.Item name="admitInstructions" label={t('instructions')}><Input.TextArea rows={6} maxLength={3000} /></Form.Item>
      <Form.Item name="admitOpen" label={t('admitOpen')} valuePropName="checked"><Switch /></Form.Item>
      <Button type="primary" htmlType="submit" loading={save.isPending}>{tc('save')}</Button>
    </Form>
  );
}

export default function ExamConfigPage() {
  const t = useTranslations('exam');
  const [pick, setPick] = useState<ExamPick>({});
  const { data: exams } = useExams(pick.yearId);
  const exam = exams?.find((e) => e.id === pick.examId);
  const { data: cfg } = useQuery({
    queryKey: ['exam', 'config', pick.examId, pick.classId],
    queryFn: () => api<{ subjects: SubjectCfg[] }>(`/exams/${pick.examId}/config`, { query: { classId: pick.classId } }),
    enabled: Boolean(pick.examId && pick.classId),
  });
  return (
    <RequirePermission permission="exam:view">
      <PageHeader title={t('config')} />
      <Card style={{ marginBottom: 16 }}>
        <ExamPicker value={pick} onChange={setPick} />
      </Card>
      {pick.examId && (
        <Card>
          <Tabs
            destroyInactiveTabPane
            items={[
              ...(pick.classId && exam?.kind !== 'GRAND_FINAL' ? [{ key: 'subjects', label: t('parts'), children: <SubjectsTab pick={{ ...pick, examId: pick.examId, classId: pick.classId }} /> }] : []),
              ...(exam?.kind === 'GRAND_FINAL' ? [{ key: 'weights', label: t('weights'), children: <WeightsTab examId={pick.examId} yearId={pick.yearId} /> }] : []),
              ...(pick.classId && exam?.kind !== 'GRAND_FINAL' ? [{ key: 'routine', label: t('routine'), children: <RoutineTab examId={pick.examId} classId={pick.classId} subjects={cfg?.subjects ?? []} /> }] : []),
              { key: 'admit', label: t('admit'), children: (
                  <Space direction="vertical" size="large" style={{ width: '100%' }}>
                    <AdmitPrint examId={pick.examId} yearId={pick.yearId} classId={pick.classId} />
                    <AdmitTab examId={pick.examId} />
                  </Space>
                ) },
            ]}
          />
          {!pick.classId && exam?.kind !== 'GRAND_FINAL' && <Alert type="info" showIcon message={t('chooseClassHelp')} style={{ marginTop: 16 }} />}
        </Card>
      )}
      {!pick.examId && <Alert type="info" showIcon message={t('chooseExamHelp')} />}
    </RequirePermission>
  );
}

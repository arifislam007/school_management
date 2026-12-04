'use client';

import { CalculatorOutlined, DownloadOutlined, FilePdfOutlined } from '@ant-design/icons';
import { EXAM_REPORTS, type ExamReport } from '@school/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Descriptions, Empty, Modal, Select, Space, Switch, Table, Tabs, Tag, Typography } from 'antd';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api, apiBlob } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ExamPicker, type ExamPick } from '@/lib/exam';
import { useJobStartedNotice } from '@/lib/jobs';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface ReportTable {
  title: string;
  columns: { key: string; label: string }[];
  rows: Record<string, unknown>[];
}

/** Opens one student's PDF (result card or tabulation row) in a new tab. */
async function openStudentPdf(examId: string, studentId: string, kind: 'result-cards' | 'tabulation', lang: string) {
  const blob = await apiBlob(`/exams/${examId}/pdf?kind=${kind}&studentId=${studentId}&lang=${lang}`);
  window.open(URL.createObjectURL(blob), '_blank', 'noopener');
}

/** Result cards / tabulation sheet as PDF: one student opens at once, a section or class goes to My downloads. */
function PdfBar({ pick, students }: { pick: ExamPick; students: { studentId: string; roll: number; name: string; section: string }[] }) {
  const t = useTranslations('exam');
  const locale = useLocale();
  const { can } = useAuth();
  const { message } = App.useApp();
  const notify = useJobStartedNotice();
  const [kind, setKind] = useState<'result-cards' | 'tabulation'>('result-cards');
  const [studentId, setStudentId] = useState<string>();
  const [lang, setLang] = useState(locale === 'bn' ? 'bn' : 'en');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      if (studentId) await openStudentPdf(pick.examId!, studentId, kind, lang);
      else {
        await api('/exams/pdf/export', { method: 'POST', body: { examId: pick.examId, kind, classId: pick.classId, sectionId: pick.sectionId, lang } });
        notify();
      }
    } catch (e) {
      message.error((e as Error).message, 8);
    } finally {
      setBusy(false);
    }
  };
  const allowed = studentId ? can('exam:view') : can('exam:export');
  return (
    <Space wrap style={{ marginBottom: 16, padding: 8, background: '#f6f8f8', borderRadius: 6 }}>
      <FilePdfOutlined style={{ color: '#b91c1c' }} />
      <Select style={{ width: 170 }} value={kind} onChange={setKind} options={[{ value: 'result-cards', label: t('pdfResultCards') }, { value: 'tabulation', label: t('pdfTabulation') }]} />
      <Select
        allowClear
        showSearch
        optionFilterProp="label"
        style={{ width: 240 }}
        placeholder={pick.sectionId ? t('pdfWholeSection') : t('pdfWholeClass')}
        value={studentId}
        onChange={setStudentId}
        options={students.map((s) => ({ value: s.studentId, label: `${s.section} · ${s.roll} · ${s.name}` }))}
      />
      <Select style={{ width: 110 }} value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'bn', label: 'বাংলা' }]} />
      <Button type="primary" ghost icon={<FilePdfOutlined />} loading={busy} disabled={!allowed} onClick={run}>{studentId ? t('pdfOpen') : t('pdfExport')}</Button>
    </Space>
  );
}

function MarkSheet({ examId, studentId, onClose }: { examId: string; studentId?: string; onClose: () => void }) {
  const t = useTranslations('exam');
  const locale = useLocale();
  const { message } = App.useApp();
  const { data } = useQuery({ queryKey: ['exam', 'marksheet', examId, studentId], queryFn: () => api<any>(`/exams/${examId}/results/${studentId}`), enabled: Boolean(studentId) });
  const [busy, setBusy] = useState(false);
  const pdf = async () => {
    setBusy(true);
    try {
      await openStudentPdf(examId, studentId!, 'result-cards', locale === 'bn' ? 'bn' : 'en');
    } catch (e) {
      message.error((e as Error).message, 8);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={Boolean(studentId)}
      onCancel={onClose}
      footer={<Button type="primary" icon={<FilePdfOutlined />} loading={busy} onClick={pdf}>{t('pdfResultCard')}</Button>}
      width={820}
      title={t('markSheet')}
    >
      {data && (
        <Space direction="vertical" style={{ width: '100%' }}>
          <div style={{ textAlign: 'center' }}>
            <Typography.Title level={4} style={{ margin: 0 }}>{data.institute?.name}</Typography.Title>
            <Typography.Text>{data.exam.name} · {data.className}</Typography.Text>
          </div>
          <Descriptions size="small" bordered column={{ xs: 1, sm: 3 }}>
            <Descriptions.Item label="Name">{data.name}</Descriptions.Item>
            <Descriptions.Item label="ID">{data.studentCode}</Descriptions.Item>
            <Descriptions.Item label="Roll">{data.roll}</Descriptions.Item>
            <Descriptions.Item label={t('section')}>{data.section}</Descriptions.Item>
            <Descriptions.Item label={t('gpa')}><b>{data.gpa.toFixed(2)}</b> ({data.letter})</Descriptions.Item>
            <Descriptions.Item label={t('position')}>{data.meritSection} / {data.sectionSize}</Descriptions.Item>
            <Descriptions.Item label={t('total')}>{data.totalObtained} / {data.totalFull}</Descriptions.Item>
            <Descriptions.Item label={t('presentDays')}>{data.presentDays} / {data.workingDays}</Descriptions.Item>
            <Descriptions.Item label={t('remark')}>{data.remarks}</Descriptions.Item>
          </Descriptions>
          <Table
            size="small"
            rowKey="subjectId"
            pagination={false}
            dataSource={data.subjects}
            columns={[
              { title: t('subject'), render: (_, s: any) => <>{s.code} {s.name} {s.isFourth && <Tag color="purple">{t('fourthTag')}</Tag>} {s.isMissing && <Tag color="red">{t('missing')}</Tag>}</> },
              { title: 'Parts', render: (_, s: any) => (s.parts ?? []).map((p: any) => `${p.code}: ${p.absent ? 'Abs' : (p.obtained ?? '—')}/${p.total}`).join(' · ') },
              { title: t('obtained'), dataIndex: 'obtained', width: 80 },
              { title: t('fullMark'), dataIndex: 'fullMark', width: 70 },
              { title: t('grade'), dataIndex: 'letter', width: 60, render: (v, s: any) => <Typography.Text type={s.passed ? undefined : 'danger'}>{v}</Typography.Text> },
              { title: t('gp'), dataIndex: 'gp', width: 60, render: (v: number) => v.toFixed(2) },
            ]}
          />
        </Space>
      )}
    </Modal>
  );
}

function ResultsTab({ pick }: { pick: ExamPick }) {
  const t = useTranslations('exam');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [studentId, setStudentId] = useState<string>();
  const results = useQuery({
    queryKey: ['exam', 'results', pick.examId, pick.classId, pick.sectionId],
    queryFn: () => api<any[]>(`/exams/${pick.examId}/results`, { query: { classId: pick.classId, sectionId: pick.sectionId } }),
    enabled: Boolean(pick.examId && pick.classId),
  });
  const publishState = useQuery({ queryKey: ['exam', 'publish', pick.examId], queryFn: () => api<{ classId: string; isPublished: boolean }[]>(`/exams/${pick.examId}/publish`), enabled: Boolean(pick.examId) });
  const published = publishState.data?.find((p) => p.classId === pick.classId)?.isPublished ?? false;

  const process = useMutation({
    mutationFn: () => api<{ students: number; passed: number; failed: number; missingSubjectMarks: number }>(`/exams/${pick.examId}/process`, { method: 'POST', body: { classId: pick.classId } }),
    onSuccess: (r) => {
      message.success(t('processed', r));
      if (r.missingSubjectMarks) message.warning(t('missingWarn', { count: r.missingSubjectMarks }), 8);
      void queryClient.invalidateQueries({ queryKey: ['exam'] });
    },
    onError: (e) => message.error((e as Error).message, 8),
  });
  const publish = useMutation({
    mutationFn: (isPublished: boolean) => api(`/exams/${pick.examId}/publish`, { method: 'PUT', body: { classId: pick.classId, isPublished } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['exam', 'publish'] }),
    onError: (e) => message.error((e as Error).message),
  });

  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        {can('exam:process') && <Button type="primary" icon={<CalculatorOutlined />} loading={process.isPending} onClick={() => process.mutate()}>{t('process')}</Button>}
        {can('exam:publish') && (
          <Space>
            <Switch checked={published} loading={publish.isPending} onChange={(v) => publish.mutate(v)} />
            <Typography.Text>{t('publish')}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('publishHelp')}</Typography.Text>
          </Space>
        )}
      </Space>
      {results.data && results.data.length > 0 && <PdfBar pick={pick} students={results.data} />}
      {results.data && !results.data.length ? (
        <Empty description={t('notProcessed')} />
      ) : (
        <Table
          size="small"
          rowKey="studentId"
          loading={results.isFetching}
          dataSource={results.data}
          pagination={{ pageSize: 100, hideOnSinglePage: true }}
          scroll={{ x: 900 }}
          onRow={(r) => ({ onClick: () => setStudentId(r.studentId), style: { cursor: 'pointer' } })}
          columns={[
            { title: t('position'), dataIndex: pick.sectionId ? 'meritSection' : 'meritClass', width: 80 },
            { title: t('section'), dataIndex: 'section', width: 80 },
            { title: '#', dataIndex: 'roll', width: 60 },
            { title: t('name'), dataIndex: 'name' },
            { title: t('total'), dataIndex: 'totalObtained', width: 80 },
            { title: t('gpa'), dataIndex: 'gpa', width: 70, render: (v: number) => <b>{v.toFixed(2)}</b> },
            { title: t('grade'), dataIndex: 'letter', width: 70 },
            {
              title: t('status'),
              width: 140,
              render: (_, r: any) => (
                <>
                  {r.passed ? <Tag color="green">{t('passed')}</Tag> : <Tag color="red">{t('failed')}{r.failedSubjects ? ` (${r.failedSubjects})` : ''}</Tag>}
                  {r.missingMarks > 0 && <Tag color="orange">{t('missing')}</Tag>}
                </>
              ),
            },
          ]}
        />
      )}
      {pick.examId && <MarkSheet examId={pick.examId} studentId={studentId} onClose={() => setStudentId(undefined)} />}
    </>
  );
}

function ReportsTab({ pick }: { pick: ExamPick }) {
  const t = useTranslations('exam');
  const { can } = useAuth();
  const { message } = App.useApp();
  const notify = useJobStartedNotice();
  const [type, setType] = useState<ExamReport>('at-a-glance');
  const [scope, setScope] = useState('class');
  const params = { classId: pick.classId, sectionId: pick.sectionId, ...(type === 'merit' ? { scope } : {}) };
  const q = useQuery({
    queryKey: ['exam', 'report', pick.examId, type, params],
    queryFn: () => api<ReportTable>(`/exams/${pick.examId}/reports/${type}`, { query: params }),
    enabled: Boolean(pick.examId),
    retry: false,
  });
  const exp = useMutation({
    mutationFn: () => api('/exams/reports/export', { method: 'POST', query: { examId: pick.examId }, body: { report: type, params: Object.fromEntries(Object.entries(params).filter(([, v]) => v)) } }),
    onSuccess: () => notify(),
    onError: (e) => message.error((e as Error).message),
  });
  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <Select style={{ width: 220 }} value={type} onChange={setType} options={EXAM_REPORTS.map((r) => ({ value: r, label: t(`reports.${r}`) }))} />
        {type === 'merit' && (
          <Select style={{ width: 140 }} value={scope} onChange={setScope} options={(['class', 'section', 'group', 'shift'] as const).map((s) => ({ value: s, label: `${t('scope')}: ${t(`scopes.${s}`)}` }))} />
        )}
        {can('exam:export') && <Button icon={<DownloadOutlined />} loading={exp.isPending} onClick={() => exp.mutate()}>{t('export')}</Button>}
      </Space>
      {q.error && <Alert type="info" showIcon message={(q.error as Error).message} />}
      {q.data && (
        <>
          <Typography.Title level={5}>{q.data.title}</Typography.Title>
          <Table
            size="small"
            rowKey={(_, i) => String(i)}
            loading={q.isFetching}
            dataSource={q.data.rows}
            pagination={{ pageSize: 100, hideOnSinglePage: true }}
            scroll={{ x: 'max-content' }}
            columns={q.data.columns.map((c) => ({ title: c.label, dataIndex: c.key, render: (v: unknown) => (typeof v === 'number' ? v : String(v ?? '')) }))}
          />
        </>
      )}
    </>
  );
}

export default function ExamResultsPage() {
  const t = useTranslations('exam');
  const [pick, setPick] = useState<ExamPick>({});
  return (
    <RequirePermission permission="exam:view">
      <PageHeader title={t('results')} />
      <Card style={{ marginBottom: 16 }}>
        <ExamPicker value={pick} onChange={setPick} withSection />
      </Card>
      {pick.examId && (
        <Card>
          <Tabs
            destroyInactiveTabPane
            items={[
              ...(pick.classId ? [{ key: 'results', label: t('results'), children: <ResultsTab pick={pick} /> }] : []),
              { key: 'reports', label: t('report'), children: <ReportsTab pick={pick} /> },
            ]}
          />
        </Card>
      )}
    </RequirePermission>
  );
}

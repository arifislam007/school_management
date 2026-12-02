'use client';

import { DownloadOutlined } from '@ant-design/icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, App, Button, Card, DatePicker, Select, Space, Table, Tabs, Tag, Tooltip } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { useAcademicOptions, useLocalName } from '@/lib/academic';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useJobStartedNotice } from '@/lib/jobs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Status = 'PRESENT' | 'ABSENT' | 'LATE' | 'LEAVE' | 'NOT_TAKEN';
const COLOR: Record<Status, string> = { PRESENT: 'green', ABSENT: 'red', LATE: 'orange', LEAVE: 'blue', NOT_TAKEN: 'default' };

function useExport() {
  const notify = useJobStartedNotice();
  const { message } = App.useApp();
  return useMutation({
    mutationFn: (body: { report: string; params: Record<string, string> }) => api('/attendance/reports/export', { method: 'POST', body }),
    onSuccess: () => notify(),
    onError: (err) => message.error((err as Error).message),
  });
}

function Toolbar({ children, onExport, canExport, loading }: { children: ReactNode; onExport: () => void; canExport: boolean; loading: boolean }) {
  const t = useTranslations('attendance.reports');
  const { can } = useAuth();
  return (
    <Space wrap style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
      <Space wrap>{children}</Space>
      {can('attendance:export') && (
        <Button icon={<DownloadOutlined />} disabled={!canExport} loading={loading} onClick={onExport}>
          {t('export')}
        </Button>
      )}
    </Space>
  );
}

const clean = (o: Record<string, string | undefined>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v)) as Record<string, string>;

function DailyTab({ summary }: { summary: boolean }) {
  const t = useTranslations('attendance');
  const ts = useTranslations('students');
  const name = useLocalName();
  const { data: opts } = useAcademicOptions();
  const exp = useExport();
  const [f, setF] = useState<Record<string, string | undefined>>({ date: dayjs().format('YYYY-MM-DD') });
  const q = useQuery({
    queryKey: ['attendance', summary ? 'daily-summary' : 'daily', f],
    queryFn: () => api<any>(`/attendance/reports/${summary ? 'daily-summary' : 'daily'}`, { query: f }),
  });
  const sections = opts?.sections.filter((s) => !f.classId || s.classId === f.classId);

  return (
    <>
      <Toolbar canExport onExport={() => exp.mutate({ report: summary ? 'daily-summary' : 'daily', params: clean(f) })} loading={exp.isPending}>
        <DatePicker allowClear={false} value={dayjs(f.date)} onChange={(d) => d && setF({ ...f, date: d.format('YYYY-MM-DD') })} />
        <Select allowClear placeholder={ts('class')} style={{ width: 140 }} value={f.classId} onChange={(classId) => setF({ ...f, classId, sectionId: undefined })} options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} />
        <Select allowClear placeholder={ts('shift')} style={{ width: 120 }} value={f.shiftId} onChange={(shiftId) => setF({ ...f, shiftId })} options={opts?.shifts.map((s) => ({ value: s.id, label: name(s) }))} />
        {!summary && (
          <>
            <Select allowClear placeholder={ts('section')} style={{ width: 200 }} value={f.sectionId} onChange={(sectionId) => setF({ ...f, sectionId })} options={sections?.map((s) => ({ value: s.id, label: s.label }))} />
            <Select
              allowClear
              placeholder={ts('status')}
              style={{ width: 140 }}
              value={f.status}
              onChange={(status) => setF({ ...f, status })}
              options={(['PRESENT', 'ABSENT', 'LATE', 'LEAVE', 'NOT_TAKEN'] as const).map((s) => ({ value: s, label: t(`status.${s}`) }))}
            />
          </>
        )}
      </Toolbar>
      {summary ? (
        <Table
          size="small"
          rowKey={(r: any) => `${r.class}-${r.shift}-${r.section}`}
          loading={q.isFetching}
          dataSource={q.data?.sections}
          pagination={false}
          scroll={{ x: 800 }}
          summary={() =>
            q.data && (
              <Table.Summary.Row style={{ fontWeight: 600 }}>
                <Table.Summary.Cell index={0} colSpan={3}>{t('reports.total')}</Table.Summary.Cell>
                {['total', 'notTaken', 'present', 'late', 'absent', 'leave', 'percent'].map((k, i) => (
                  <Table.Summary.Cell key={k} index={i + 3}>{q.data.totals[k]}</Table.Summary.Cell>
                ))}
              </Table.Summary.Row>
            )
          }
          columns={[
            { title: ts('class'), dataIndex: 'class' },
            { title: ts('shift'), dataIndex: 'shift' },
            { title: ts('section'), dataIndex: 'section' },
            { title: t('reports.students'), dataIndex: 'total' },
            { title: t('status.NOT_TAKEN'), dataIndex: 'notTaken' },
            { title: t('status.PRESENT'), dataIndex: 'present' },
            { title: t('status.LATE'), dataIndex: 'late' },
            { title: t('status.ABSENT'), dataIndex: 'absent' },
            { title: t('status.LEAVE'), dataIndex: 'leave' },
            { title: t('reports.percent'), dataIndex: 'percent' },
          ]}
        />
      ) : (
        <Table
          size="small"
          rowKey="studentId"
          loading={q.isFetching}
          dataSource={q.data?.rows}
          pagination={{ pageSize: 100, hideOnSinglePage: true }}
          scroll={{ x: 900 }}
          columns={[
            { title: ts('class'), render: (_, r: any) => `${r.class} / ${r.shift} / ${r.section}` },
            { title: ts('roll'), dataIndex: 'roll', width: 70 },
            { title: ts('studentId'), dataIndex: 'studentCode' },
            { title: ts('name'), dataIndex: 'name' },
            { title: ts('status'), dataIndex: 'status', render: (s: Status) => <Tag color={COLOR[s]}>{t(`status.${s}`)}</Tag> },
            { title: t('inOut'), render: (_, r: any) => [r.inAt, r.outAt].filter(Boolean).join(' – ') },
            { title: ts('guardianMobile'), dataIndex: 'guardianMobile' },
          ]}
        />
      )}
    </>
  );
}

function MonthlyTab() {
  const t = useTranslations('attendance');
  const ts = useTranslations('students');
  const { data: opts } = useAcademicOptions();
  const exp = useExport();
  const [month, setMonth] = useState(dayjs().format('YYYY-MM'));
  const [sectionId, setSectionId] = useState<string>();
  const q = useQuery({
    queryKey: ['attendance', 'monthly', month, sectionId],
    queryFn: () => api<any>('/attendance/reports/monthly', { query: { month, sectionId } }),
    enabled: Boolean(sectionId),
  });
  const shortOf = (s?: Status) => (s && s !== 'NOT_TAKEN' ? t(`short.${s}`) : '');

  return (
    <>
      <Toolbar canExport={Boolean(sectionId)} onExport={() => exp.mutate({ report: 'monthly', params: { month, sectionId: sectionId! } })} loading={exp.isPending}>
        <DatePicker picker="month" allowClear={false} value={dayjs(`${month}-01`)} onChange={(d) => d && setMonth(d.format('YYYY-MM'))} />
        <Select showSearch optionFilterProp="label" placeholder={ts('section')} style={{ width: 240 }} value={sectionId} onChange={setSectionId} options={opts?.sections.map((s) => ({ value: s.id, label: s.label }))} />
        {q.data && <Tag>{t('reports.workingDays')}: {q.data.workingDays}</Tag>}
      </Toolbar>
      {q.error && <Alert type="error" showIcon message={(q.error as Error).message} />}
      {q.data && (
        <Table
          size="small"
          bordered
          rowKey="studentId"
          loading={q.isFetching}
          dataSource={q.data.students}
          pagination={false}
          scroll={{ x: 'max-content' }}
          columns={[
            { title: ts('roll'), dataIndex: 'roll', fixed: 'left', width: 50 },
            { title: ts('name'), dataIndex: 'name', fixed: 'left', width: 180 },
            ...q.data.days.map((d: { date: string; holiday: boolean }) => ({
              title: d.date.slice(8),
              key: d.date,
              width: 34,
              align: 'center' as const,
              onCell: () => ({ style: d.holiday ? { background: '#f5f5f5' } : {} }),
              render: (_: unknown, s: any) =>
                d.holiday ? (
                  t('reports.holidayShort')
                ) : (
                  <Tooltip title={s.marks[d.date] ? t(`status.${s.marks[d.date]}` as 'status.PRESENT') : undefined}>
                    <span style={{ color: s.marks[d.date] === 'ABSENT' ? '#ff4d4f' : s.marks[d.date] === 'LATE' ? '#d48806' : undefined }}>{shortOf(s.marks[d.date])}</span>
                  </Tooltip>
                ),
            })),
            { title: t('short.PRESENT'), dataIndex: 'present', width: 40 },
            { title: t('short.LATE'), dataIndex: 'late', width: 40 },
            { title: t('short.ABSENT'), dataIndex: 'absent', width: 40 },
            { title: t('short.LEAVE'), dataIndex: 'leave', width: 40 },
            { title: '%', dataIndex: 'percent', width: 55 },
          ]}
        />
      )}
    </>
  );
}

function SectionsTab() {
  const t = useTranslations('attendance');
  const ts = useTranslations('students');
  const name = useLocalName();
  const { data: opts } = useAcademicOptions();
  const exp = useExport();
  const [f, setF] = useState<Record<string, string | undefined>>({
    from: dayjs().startOf('month').format('YYYY-MM-DD'),
    to: dayjs().format('YYYY-MM-DD'),
  });
  const q = useQuery({ queryKey: ['attendance', 'sections', f], queryFn: () => api<any>('/attendance/reports/sections', { query: f }) });

  return (
    <>
      <Toolbar canExport onExport={() => exp.mutate({ report: 'sections', params: clean(f) })} loading={exp.isPending}>
        <DatePicker.RangePicker
          allowClear={false}
          value={[dayjs(f.from), dayjs(f.to)]}
          onChange={(r) => r?.[0] && r[1] && setF({ ...f, from: r[0].format('YYYY-MM-DD'), to: r[1].format('YYYY-MM-DD') })}
        />
        <Select allowClear placeholder={ts('class')} style={{ width: 140 }} value={f.classId} onChange={(classId) => setF({ ...f, classId })} options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} />
      </Toolbar>
      <Table
        size="small"
        rowKey="sectionId"
        loading={q.isFetching}
        dataSource={q.data?.sections}
        pagination={false}
        scroll={{ x: 800 }}
        columns={[
          { title: ts('class'), dataIndex: 'class' },
          { title: ts('shift'), dataIndex: 'shift' },
          { title: ts('section'), dataIndex: 'section' },
          { title: t('reports.students'), dataIndex: 'students' },
          { title: t('reports.workingDays'), dataIndex: 'workingDays' },
          { title: t('status.PRESENT'), dataIndex: 'present' },
          { title: t('status.LATE'), dataIndex: 'late' },
          { title: t('status.ABSENT'), dataIndex: 'absent' },
          { title: t('status.LEAVE'), dataIndex: 'leave' },
          { title: t('reports.percent'), dataIndex: 'percent', render: (v: number | null) => (v === null ? '—' : `${v}%`) },
        ]}
      />
    </>
  );
}

export default function AttendanceReportsPage() {
  const t = useTranslations('attendance.reports');
  return (
    <RequirePermission permission="attendance:view">
      <PageHeader title={t('title')} />
      <Card>
        <Tabs
          destroyInactiveTabPane
          items={[
            { key: 'daily', label: t('daily'), children: <DailyTab summary={false} /> },
            { key: 'summary', label: t('dailySummary'), children: <DailyTab summary /> },
            { key: 'monthly', label: t('monthly'), children: <MonthlyTab /> },
            { key: 'sections', label: t('sections'), children: <SectionsTab /> },
          ]}
        />
      </Card>
    </RequirePermission>
  );
}

'use client';

import { FileExcelOutlined, PrinterOutlined, SearchOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Button, Card, Checkbox, Col, DatePicker, Row, Select, Space, Statistic, Table, Tabs } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { Link } from '@/i18n/routing';
import { CategorySelect, currentYearId, useAcademicOptions, useLocalName } from '@/lib/academic';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { qs, taka, useFeeOptions, useFileActions } from '@/lib/fees';

interface Collection {
  total: number;
  count: number;
  byHead: { feeHeadId: string; feeHead: string; amount: number }[];
  byMethod: { method: string; amount: number }[];
  byCollector: { userId: string | null; name: string; amount: number }[];
  byDay: { date: string; amount: number }[];
  receipts: { id: string; receiptNo: string; date: string; studentCode: string; name: string; class: string; roll: number | null; method: string; heads: string; total: number; receivedBy: string }[];
}
interface Dues {
  students: number;
  total: number;
  byHead: { feeHeadId: string; feeHead: string; amount: number }[];
  byClass: { class: string; classBn: string | null; students: number; due: number }[];
  rows: {
    studentId: string; studentCode: string; name: string; fatherName: string | null; mobile: string | null; class: string; section: string; roll: number;
    items: number; dueFrom: string | null; details: string; due: number; lines: { label: string; dueDate: string; due: number }[];
  }[];
}

const fmt = (d: Dayjs) => d.format('YYYY-MM-DD');

function SmallTable({ title, rows }: { title: string; rows: { key: string; label: string; amount: number }[] }) {
  return (
    <Card size="small" title={title} style={{ height: '100%' }}>
      <Table size="small" pagination={false} rowKey="key" dataSource={rows} showHeader={false} columns={[{ dataIndex: 'label' }, { dataIndex: 'amount', align: 'right', render: taka }]} />
    </Card>
  );
}

function CollectionTab() {
  const t = useTranslations('fees');
  const { can } = useAuth();
  const { download } = useFileActions();
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs(), dayjs()]);
  const [run, setRun] = useState({ from: fmt(dayjs()), to: fmt(dayjs()) });
  const report = useQuery({ queryKey: ['fee-collection', run], queryFn: () => api<Collection>('/fees/reports/collection', { query: run }) });
  const d = report.data;
  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <DatePicker.RangePicker value={range} allowClear={false} onChange={(r) => r && setRange([r[0]!, r[1]!])} />
        <Button type="primary" icon={<SearchOutlined />} onClick={() => setRun({ from: fmt(range[0]), to: fmt(range[1]) })}>{t('run')}</Button>
        {can('fees:export') && (
          <Button icon={<FileExcelOutlined />} onClick={() => download(`/fees/reports/collection?${qs({ ...run, format: 'xlsx' })}`, `fee-collection-${run.from}-${run.to}.xlsx`)}>{t('excel')}</Button>
        )}
      </Space>
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={12} md={6}><Card size="small"><Statistic title={t('sum')} prefix="৳" value={taka(d?.total)} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title={t('receipts')} value={d?.count ?? 0} /></Card></Col>
      </Row>
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={24} md={8}><SmallTable title={t('byHead')} rows={(d?.byHead ?? []).map((x) => ({ key: x.feeHeadId, label: x.feeHead, amount: x.amount }))} /></Col>
        <Col xs={24} md={8}><SmallTable title={t('byMethod')} rows={(d?.byMethod ?? []).map((x) => ({ key: x.method, label: t(`methods.${x.method}`), amount: x.amount }))} /></Col>
        <Col xs={24} md={8}><SmallTable title={t('byCollector')} rows={(d?.byCollector ?? []).map((x) => ({ key: x.userId ?? '-', label: x.name, amount: x.amount }))} /></Col>
      </Row>
      <Table
        rowKey="id"
        size="small"
        loading={report.isFetching}
        dataSource={d?.receipts}
        scroll={{ x: 1000 }}
        pagination={{ pageSize: 50 }}
        columns={[
          { title: t('date'), dataIndex: 'date', width: 100, render: (v) => dayjs(v).format('DD MMM YY') },
          { title: t('receiptNo'), dataIndex: 'receiptNo', width: 130 },
          { title: 'ID', dataIndex: 'studentCode', width: 100 },
          { title: t('student'), dataIndex: 'name' },
          { title: t('class'), dataIndex: 'class', width: 110 },
          { title: t('roll'), dataIndex: 'roll', width: 60 },
          { title: t('feeHead'), dataIndex: 'heads' },
          { title: t('method'), dataIndex: 'method', width: 90, render: (v) => t(`methods.${v}`) },
          { title: t('receivedBy'), dataIndex: 'receivedBy', width: 130 },
          { title: t('amount'), dataIndex: 'total', width: 100, align: 'right', render: taka },
        ]}
      />
    </>
  );
}

function DuesTab() {
  const t = useTranslations('fees');
  const name = useLocalName();
  const { can } = useAuth();
  const { download, openPdf } = useFileActions();
  const { data: opts } = useAcademicOptions();
  const { data: feeOpts } = useFeeOptions();
  const [detailed, setDetailed] = useState(false);
  const [f, setF] = useState<{ academicYearId?: string; classId?: string; sectionId?: string; feeHeadId?: string; asOf: Dayjs }>({ asOf: dayjs() });
  const yearId = f.academicYearId ?? currentYearId(opts);
  const [run, setRun] = useState<Record<string, string | undefined>>();
  const report = useQuery({ queryKey: ['fee-dues', run], queryFn: () => api<Dues>('/fees/reports/dues', { query: run }), enabled: Boolean(run?.academicYearId) });
  const show = () => setRun({ academicYearId: yearId, classId: f.classId, sectionId: f.sectionId, feeHeadId: f.feeHeadId, asOf: fmt(f.asOf) });
  const d = report.data;
  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <Select style={{ width: 120 }} value={yearId} onChange={(v) => setF({ ...f, academicYearId: v })} options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} />
        <Select allowClear style={{ width: 150 }} placeholder={t('class')} value={f.classId} onChange={(v) => setF({ ...f, classId: v, sectionId: undefined })} options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} />
        <Select
          allowClear
          style={{ width: 200 }}
          placeholder={t('section')}
          value={f.sectionId}
          disabled={!f.classId}
          onChange={(v) => setF({ ...f, sectionId: v })}
          options={opts?.sections.filter((s) => s.classId === f.classId).map((s) => ({ value: s.id, label: s.label }))}
        />
        <Select allowClear style={{ width: 170 }} placeholder={t('feeHead')} value={f.feeHeadId} onChange={(v) => setF({ ...f, feeHeadId: v })} options={feeOpts?.heads.map((h) => ({ value: h.id, label: h.name }))} />
        <span>{t('asOf')}</span>
        <DatePicker value={f.asOf} allowClear={false} onChange={(v) => v && setF({ ...f, asOf: v })} />
        <Button type="primary" icon={<SearchOutlined />} onClick={show} disabled={!yearId}>{t('run')}</Button>
        {run && (
          <>
            <Checkbox checked={detailed} onChange={(e) => setDetailed(e.target.checked)}>{t('detailed')}</Checkbox>
            <Button icon={<PrinterOutlined />} onClick={() => openPdf(`/fees/reports/dues?${qs({ ...run, format: 'pdf', detailed })}`)}>{t('print')}</Button>
            <Button onClick={() => openPdf(`/fees/reports/dues?${qs({ ...run, format: 'pdf', lang: 'bn', detailed })}`)}>{t('printBn')}</Button>
          </>
        )}
        {can('fees:export') && run && (
          <Button icon={<FileExcelOutlined />} onClick={() => download(`/fees/reports/dues?${qs({ ...run, format: 'xlsx' })}`, `fee-dues-${run.asOf}.xlsx`)}>{t('excel')}</Button>
        )}
      </Space>
      {d && (
        <Row gutter={16} style={{ marginBottom: 16 }}>
          <Col xs={12} md={6}><Card size="small"><Statistic title={t('due')} prefix="৳" value={taka(d.total)} valueStyle={{ color: '#cf1322' }} /></Card></Col>
          <Col xs={12} md={6}><Card size="small"><Statistic title={t('students')} value={d.students} /></Card></Col>
          <Col xs={24} md={12}><SmallTable title={t('byHead')} rows={d.byHead.map((x) => ({ key: x.feeHeadId, label: x.feeHead, amount: x.amount }))} /></Col>
          <Col xs={24} style={{ marginTop: 16 }}>
            <SmallTable title={t('byClass')} rows={d.byClass.map((c) => ({ key: c.class, label: `${name({ id: c.class, name: c.class, nameBn: c.classBn })} (${c.students} ${t('students')})`, amount: c.due }))} />
          </Col>
        </Row>
      )}
      <Table
        rowKey="studentId"
        size="small"
        loading={report.isFetching}
        dataSource={d?.rows}
        scroll={{ x: 1000 }}
        pagination={{ pageSize: 100 }}
        expandable={{
          expandedRowRender: (r) => (
            <Table
              size="small"
              rowKey="label"
              pagination={false}
              dataSource={r.lines}
              style={{ maxWidth: 520 }}
              columns={[
                { title: t('particulars'), dataIndex: 'label' },
                { title: t('dueDate'), dataIndex: 'dueDate', width: 110, render: (v) => dayjs(v).format('DD MMM YY') },
                { title: t('due'), dataIndex: 'due', width: 100, align: 'right', render: taka },
              ]}
            />
          ),
        }}
        columns={[
          { title: 'ID', dataIndex: 'studentCode', width: 100, render: (v, r) => <Link href={`/fees/collect?student=${r.studentId}`}>{v}</Link> },
          { title: t('student'), dataIndex: 'name' },
          { title: t('class'), width: 120, render: (_, r) => `${r.class} ${r.section}` },
          { title: t('roll'), dataIndex: 'roll', width: 60 },
          { title: t('mobile'), dataIndex: 'mobile', width: 120 },
          { title: t('unpaidItems'), dataIndex: 'details', ellipsis: true },
          { title: t('due'), dataIndex: 'due', width: 110, align: 'right', render: (v) => <b>{taka(v)}</b> },
        ]}
      />
    </>
  );
}

interface FreeReport {
  total: number;
  categories: { id: string; name: string; nameBn: string | null; count: number }[];
  rows: { studentId: string; studentCode: string; name: string; fatherName: string | null; mobile: string | null; category: string; class: string; group: string | null; section: string; roll: number }[];
}

/** Full Free and Sponsored students, printable. */
function FreeStudentsTab() {
  const t = useTranslations('fees');
  const name = useLocalName();
  const { can } = useAuth();
  const { openPdf, download } = useFileActions();
  const { data: opts } = useAcademicOptions();
  const [f, setF] = useState<{ academicYearId?: string; categoryId?: string | null; classId?: string; sectionId?: string }>({});
  const query = { academicYearId: f.academicYearId ?? currentYearId(opts), categoryId: f.categoryId ?? undefined, classId: f.classId, sectionId: f.sectionId };
  const report = useQuery({ queryKey: ['free-students', query], queryFn: () => api<FreeReport>('/students/reports/free', { query }), enabled: Boolean(query.academicYearId) });
  const d = report.data;
  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <Select style={{ width: 120 }} value={query.academicYearId} onChange={(v) => setF({ ...f, academicYearId: v })} options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} />
        <CategorySelect style={{ width: 200 }} placeholder={t('allFree')} value={f.categoryId} onChange={(v) => setF({ ...f, categoryId: v })} />
        <Select allowClear style={{ width: 150 }} placeholder={t('class')} value={f.classId} onChange={(v) => setF({ ...f, classId: v, sectionId: undefined })} options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} />
        <Select
          allowClear
          style={{ width: 200 }}
          placeholder={t('section')}
          disabled={!f.classId}
          value={f.sectionId}
          onChange={(v) => setF({ ...f, sectionId: v })}
          options={opts?.sections.filter((s) => s.classId === f.classId).map((s) => ({ value: s.id, label: s.label }))}
        />
        <Button type="primary" icon={<PrinterOutlined />} onClick={() => openPdf(`/students/reports/free?${qs({ ...query, format: 'pdf' })}`)}>{t('print')}</Button>
        <Button onClick={() => openPdf(`/students/reports/free?${qs({ ...query, format: 'pdf', lang: 'bn' })}`)}>{t('printBn')}</Button>
        {can('fees:export') && <Button icon={<FileExcelOutlined />} onClick={() => download(`/students/reports/free?${qs({ ...query, format: 'xlsx' })}`, 'free-students.xlsx')}>{t('excel')}</Button>}
      </Space>
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={12} md={6}><Card size="small"><Statistic title={t('students')} value={d?.total ?? 0} valueStyle={{ color: '#722ed1' }} /></Card></Col>
        {d?.categories.map((c) => (
          <Col key={c.id} xs={12} md={6}><Card size="small"><Statistic title={name(c)} value={c.count} /></Card></Col>
        ))}
      </Row>
      <Table
        rowKey="studentId"
        size="small"
        loading={report.isFetching}
        dataSource={d?.rows}
        scroll={{ x: 900 }}
        pagination={{ pageSize: 100 }}
        columns={[
          { title: t('category'), dataIndex: 'category', width: 120 },
          { title: 'ID', dataIndex: 'studentCode', width: 100, render: (v, r) => <Link href={`/students/${r.studentId}`}>{v}</Link> },
          { title: t('student'), dataIndex: 'name' },
          { title: t('fatherName'), dataIndex: 'fatherName' },
          { title: t('class'), width: 140, render: (_, r) => `${r.class}${r.group ? ` (${r.group})` : ''} ${r.section}` },
          { title: t('roll'), dataIndex: 'roll', width: 60 },
          { title: t('mobile'), dataIndex: 'mobile', width: 120 },
        ]}
      />
    </>
  );
}

function FeeReportsContent() {
  const t = useTranslations('fees');
  return (
    <>
      <PageHeader title={t('reportsTitle')} />
      <Card>
        <Tabs
          items={[
            { key: 'collection', label: t('collectionReport'), children: <CollectionTab /> },
            { key: 'dues', label: t('dueReport'), children: <DuesTab /> },
            { key: 'free', label: t('freeReport'), children: <FreeStudentsTab /> },
          ]}
        />
      </Card>
    </>
  );
}

export default function FeeReportsPage() {
  return (
    <RequirePermission permission="fees:view">
      <FeeReportsContent />
    </RequirePermission>
  );
}

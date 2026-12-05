'use client';

import { CloudUploadOutlined, FileExcelOutlined, SearchOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, DatePicker, Row, Select, Space, Statistic, Table, Tabs, Tag } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { drCr, qs, taka, useFileActions, useLedgers } from '@/lib/fees';

interface Statement {
  ledger: { id: string; code: string; name: string; type: string; isCashBank: boolean };
  opening: number; totalDebit: number; totalCredit: number; closing: number;
  rows: { voucherId: string; date: string; voucherNo: string; type: string; particulars: string; narration: string; debit: number; credit: number; balance: number }[];
}
interface Trial { rows: { ledgerId: string; code: string; name: string; type: string; debit: number; credit: number }[]; totalDebit: number; totalCredit: number; balanced: boolean; difference: number }
interface IE { income: { ledgerId: string; code: string; name: string; amount: number }[]; expense: { ledgerId: string; code: string; name: string; amount: number }[]; totalIncome: number; totalExpense: number; surplus: number }
interface Summary { balances: { ledgerId: string; name: string; balance: number }[]; todayCollection: number; todayReceipts: number; monthIncome: number; monthExpense: number }

const fmt = (d: Dayjs) => d.format('YYYY-MM-DD');

function ExcelButton({ path, file }: { path: string; file: string }) {
  const t = useTranslations('accounts');
  const { can } = useAuth();
  const { download } = useFileActions();
  if (!can('accounts:export')) return null;
  return <Button icon={<FileExcelOutlined />} onClick={() => download(path, file)}>{t('excel')}</Button>;
}

function StatementTab() {
  const t = useTranslations('accounts');
  const { data: ledgers } = useLedgers(true);
  const [ledgerId, setLedgerId] = useState<string>();
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().startOf('month'), dayjs()]);
  const [run, setRun] = useState<{ ledgerId: string; from: string; to: string }>();
  useEffect(() => {
    if (!ledgerId && ledgers?.length) setLedgerId(ledgers.find((l) => l.systemKey === 'CASH')?.id ?? ledgers[0].id);
  }, [ledgers, ledgerId]);
  const report = useQuery({ queryKey: ['ledger-statement', run], queryFn: () => api<Statement>('/accounts/reports/ledger', { query: run }), enabled: Boolean(run) });
  const d = report.data;
  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <Select
          showSearch
          optionFilterProp="label"
          style={{ width: 300 }}
          value={ledgerId}
          onChange={setLedgerId}
          options={ledgers?.map((l) => ({ value: l.id, label: `${l.code} ${l.name}${l.isCashBank ? ' ★' : ''}` }))}
        />
        <DatePicker.RangePicker value={range} allowClear={false} onChange={(r) => r && setRange([r[0]!, r[1]!])} />
        <Button type="primary" icon={<SearchOutlined />} disabled={!ledgerId} onClick={() => setRun({ ledgerId: ledgerId!, from: fmt(range[0]), to: fmt(range[1]) })}>{t('run')}</Button>
        {run && <ExcelButton path={`/accounts/reports/ledger?${qs({ ...run, format: 'xlsx' })}`} file={`ledger-${run.from}-${run.to}.xlsx`} />}
      </Space>
      {d && (
        <Row gutter={16} style={{ marginBottom: 16 }}>
          <Col xs={12} md={6}><Card size="small"><Statistic title={t('opening')} value={drCr(d.opening)} /></Card></Col>
          <Col xs={12} md={6}><Card size="small"><Statistic title={t('debit')} value={taka(d.totalDebit)} /></Card></Col>
          <Col xs={12} md={6}><Card size="small"><Statistic title={t('credit')} value={taka(d.totalCredit)} /></Card></Col>
          <Col xs={12} md={6}><Card size="small"><Statistic title={t('closing')} value={drCr(d.closing)} valueStyle={{ color: '#0f766e' }} /></Card></Col>
        </Row>
      )}
      <Table
        rowKey={(r) => `${r.voucherId}-${r.debit}-${r.credit}-${r.balance}`}
        size="small"
        loading={report.isFetching}
        dataSource={d?.rows}
        scroll={{ x: 950 }}
        pagination={{ pageSize: 100 }}
        columns={[
          { title: t('date'), dataIndex: 'date', width: 100, render: (v) => dayjs(v).format('DD MMM YY') },
          { title: t('voucherNo'), dataIndex: 'voucherNo', width: 120 },
          { title: t('particulars'), dataIndex: 'particulars' },
          { title: t('narration'), dataIndex: 'narration', ellipsis: true },
          { title: d?.ledger.isCashBank ? t('types.RECEIPT') : t('debit'), dataIndex: 'debit', width: 110, align: 'right', render: (v) => (v ? taka(v) : '') },
          { title: d?.ledger.isCashBank ? t('types.PAYMENT') : t('credit'), dataIndex: 'credit', width: 110, align: 'right', render: (v) => (v ? taka(v) : '') },
          { title: t('balance'), dataIndex: 'balance', width: 140, align: 'right', render: drCr },
        ]}
      />
    </>
  );
}

function TrialTab() {
  const t = useTranslations('accounts');
  const [date, setDate] = useState<Dayjs>(dayjs());
  const [run, setRun] = useState(fmt(dayjs()));
  const report = useQuery({ queryKey: ['trial-balance', run], queryFn: () => api<Trial>('/accounts/reports/trial-balance', { query: { date: run } }) });
  const d = report.data;
  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <span>{t('asOn')}</span>
        <DatePicker value={date} allowClear={false} onChange={(v) => v && setDate(v)} />
        <Button type="primary" icon={<SearchOutlined />} onClick={() => setRun(fmt(date))}>{t('run')}</Button>
        <ExcelButton path={`/accounts/reports/trial-balance?${qs({ date: run, format: 'xlsx' })}`} file={`trial-balance-${run}.xlsx`} />
        {d && (d.balanced ? <Tag color="green">{t('balanced')}</Tag> : <Alert type="warning" showIcon message={t('notBalanced', { diff: taka(Math.abs(d.difference)) })} />)}
      </Space>
      <Table
        rowKey="ledgerId"
        size="small"
        loading={report.isFetching}
        dataSource={d?.rows}
        pagination={false}
        columns={[
          { title: t('code'), dataIndex: 'code', width: 90 },
          { title: t('ledger'), dataIndex: 'name' },
          { title: t('type'), dataIndex: 'type', width: 120, render: (v) => t(`ledgerTypes.${v}`) },
          { title: t('debit'), dataIndex: 'debit', width: 140, align: 'right', render: (v) => (v ? taka(v) : '') },
          { title: t('credit'), dataIndex: 'credit', width: 140, align: 'right', render: (v) => (v ? taka(v) : '') },
        ]}
        summary={() =>
          d && (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={3}><b>{t('total')}</b></Table.Summary.Cell>
              <Table.Summary.Cell index={1} align="right"><b>{taka(d.totalDebit)}</b></Table.Summary.Cell>
              <Table.Summary.Cell index={2} align="right"><b>{taka(d.totalCredit)}</b></Table.Summary.Cell>
            </Table.Summary.Row>
          )
        }
      />
    </>
  );
}

function IncomeExpenditureTab() {
  const t = useTranslations('accounts');
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().startOf('month'), dayjs()]);
  const [run, setRun] = useState({ from: fmt(dayjs().startOf('month')), to: fmt(dayjs()) });
  const report = useQuery({ queryKey: ['income-expenditure', run], queryFn: () => api<IE>('/accounts/reports/income-expenditure', { query: run }) });
  const d = report.data;
  const side = (title: string, rows: IE['income'], total: number) => (
    <Card size="small" title={title}>
      <Table
        rowKey="ledgerId"
        size="small"
        pagination={false}
        dataSource={rows}
        columns={[{ dataIndex: 'name', render: (v, r) => `${r.code} ${v}` }, { dataIndex: 'amount', align: 'right', width: 130, render: taka }]}
        showHeader={false}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0}><b>{title}</b></Table.Summary.Cell>
            <Table.Summary.Cell index={1} align="right"><b>{taka(total)}</b></Table.Summary.Cell>
          </Table.Summary.Row>
        )}
      />
    </Card>
  );
  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <DatePicker.RangePicker value={range} allowClear={false} onChange={(r) => r && setRange([r[0]!, r[1]!])} />
        <Button type="primary" icon={<SearchOutlined />} onClick={() => setRun({ from: fmt(range[0]), to: fmt(range[1]) })}>{t('run')}</Button>
        <ExcelButton path={`/accounts/reports/income-expenditure?${qs({ ...run, format: 'xlsx' })}`} file={`income-expenditure-${run.from}-${run.to}.xlsx`} />
      </Space>
      {d && (
        <>
          <Row gutter={16}>
            <Col xs={24} md={12}>{side(t('totalIncome'), d.income, d.totalIncome)}</Col>
            <Col xs={24} md={12}>{side(t('totalExpense'), d.expense, d.totalExpense)}</Col>
          </Row>
          <Card size="small" style={{ marginTop: 16 }}>
            <Statistic title={d.surplus >= 0 ? t('surplus') : t('deficit')} prefix="৳" value={taka(Math.abs(d.surplus))} valueStyle={{ color: d.surplus >= 0 ? '#389e0d' : '#cf1322' }} />
          </Card>
        </>
      )}
    </>
  );
}

function AccountReportsContent() {
  const t = useTranslations('accounts');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const summary = useQuery({ queryKey: ['accounts-summary'], queryFn: () => api<Summary>('/accounts/reports/summary') });
  const post = useMutation({
    mutationFn: () => api<{ posted: number }>('/accounts/admission-payments/post', { method: 'POST' }),
    onSuccess: (r) => {
      message.success(t('postedAdmission', { n: r.posted }));
      void queryClient.invalidateQueries();
    },
    onError: (e) => message.error((e as Error).message),
  });
  const s = summary.data;
  return (
    <>
      <PageHeader
        title={t('reportsTitle')}
        extra={can('accounts:setup') && <Button icon={<CloudUploadOutlined />} loading={post.isPending} onClick={() => post.mutate()}>{t('postAdmission')}</Button>}
      />
      {s && (
        <Row gutter={16} style={{ marginBottom: 16 }}>
          <Col xs={12} md={6}><Card size="small"><Statistic title={t('todayCollection')} prefix="৳" value={taka(s.todayCollection)} suffix={<span style={{ fontSize: 13 }}>({s.todayReceipts})</span>} /></Card></Col>
          <Col xs={12} md={6}><Card size="small"><Statistic title={t('monthIncome')} prefix="৳" value={taka(s.monthIncome)} valueStyle={{ color: '#389e0d' }} /></Card></Col>
          <Col xs={12} md={6}><Card size="small"><Statistic title={t('monthExpense')} prefix="৳" value={taka(s.monthExpense)} valueStyle={{ color: '#cf1322' }} /></Card></Col>
          <Col xs={12} md={6}>
            <Card size="small">
              {s.balances.map((b) => (
                <div key={b.ledgerId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}><span>{b.name}</span><b>{drCr(b.balance)}</b></div>
              ))}
            </Card>
          </Col>
        </Row>
      )}
      <Card>
        <Tabs
          items={[
            { key: 'statement', label: t('cashBook'), children: <StatementTab /> },
            { key: 'trial', label: t('trialBalance'), children: <TrialTab /> },
            { key: 'ie', label: t('incomeExpenditure'), children: <IncomeExpenditureTab /> },
          ]}
        />
      </Card>
    </>
  );
}

export default function AccountReportsPage() {
  return (
    <RequirePermission permission="accounts:view">
      <AccountReportsContent />
    </RequirePermission>
  );
}

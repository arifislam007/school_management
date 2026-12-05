'use client';

import { DeleteOutlined, PlusOutlined, PrinterOutlined, StopOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Col, DatePicker, Descriptions, Empty, Input, InputNumber, Row, Select, Space, Statistic, Table, Tag, Typography,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { StudentPicker } from '@/components/student-picker';
import { useAcademicOptions } from '@/lib/academic';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { addMoney, taka, useFeeOptions, useFileActions } from '@/lib/fees';
import { DUE_COLORS, useCancelReceipt, type Due } from '../shared';

interface ReceiptRow { id: string; receiptNo: string; date: string; total: number; method: string; status: 'ACTIVE' | 'CANCELLED' }
interface Account {
  student: { id: string; studentCode: string; name: string; nameBn: string | null; fatherName: string | null; mobile: string | null; guardianMobile: string | null };
  enrollment: { id: string; academicYearId: string; year: string; class: { name: string }; section: { name: string }; shift: string; group: string | null; roll: number; category: { name: string; feeExempt: boolean } | null } | null;
  exempt: boolean;
  academicYearId: string | null;
  dues: Due[];
  earlierDues: Due[];
  totals: { amount: number; waiver: number; paid: number; due: number; earlierDue: number };
  receipts: ReceiptRow[];
}
interface Extra { key: number; feeHeadId?: string; label?: string; amount?: number }

const METHOD_LEDGER: Record<string, string> = { CASH: 'CASH', BANK: 'BANK', CARD: 'BANK', BKASH: 'MOBILE', NAGAD: 'MOBILE', ROCKET: 'MOBILE' };

function CollectContent() {
  const t = useTranslations('fees');
  const params = useSearchParams();
  const { can } = useAuth();
  const { message, modal } = App.useApp();
  const queryClient = useQueryClient();
  const { data: academic } = useAcademicOptions();
  const { data: options } = useFeeOptions();
  const { openPdf } = useFileActions();
  const [studentId, setStudentId] = useState<string | undefined>(params.get('student') ?? undefined);
  const [yearId, setYearId] = useState<string>();
  const [selected, setSelected] = useState<string[]>([]);
  const [payNow, setPayNow] = useState<Record<string, number>>({});
  const [extras, setExtras] = useState<Extra[]>([]);
  const [date, setDate] = useState<Dayjs>(dayjs());
  const [method, setMethod] = useState('CASH');
  const [ledgerId, setLedgerId] = useState<string>();
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();

  const account = useQuery({
    queryKey: ['fee-account', studentId, yearId],
    queryFn: () => api<Account>(`/fees/students/${studentId}`, { query: { academicYearId: yearId } }),
    enabled: Boolean(studentId),
  });
  const acc = account.data;

  useEffect(() => {
    setSelected([]);
    setPayNow({});
    setExtras([]);
    setError(undefined);
  }, [studentId, yearId]);

  // Default "received into" account follows the payment method.
  useEffect(() => {
    const key = METHOD_LEDGER[method];
    setLedgerId(options?.cashLedgers.find((l) => l.systemKey === key)?.id ?? options?.cashLedgers[0]?.id);
  }, [method, options]);

  const allDues = useMemo(() => [...(acc?.earlierDues ?? []), ...(acc?.dues ?? [])], [acc]);
  const payable = allDues.filter((d) => d.due > 0);
  const amountFor = (d: Due) => payNow[d.id] ?? d.due;
  const total = addMoney(...selected.map((id) => amountFor(allDues.find((d) => d.id === id)!)), ...extras.map((e) => e.amount ?? 0));
  const today = dayjs().format('YYYY-MM-DD');

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['fee-account', studentId] });
    void queryClient.invalidateQueries({ queryKey: ['receipts'] });
  };

  const collect = useMutation({
    mutationFn: () =>
      api<{ id: string; receiptNo: string }>('/fees/collect', {
        method: 'POST',
        body: {
          studentId,
          date: date.format('YYYY-MM-DD'),
          method,
          ledgerId,
          reference,
          note,
          dues: selected.map((id) => ({ studentFeeId: id, amount: amountFor(allDues.find((d) => d.id === id)!) })),
          extras: extras.filter((e) => e.feeHeadId && e.amount).map((e) => ({ feeHeadId: e.feeHeadId, label: e.label, amount: e.amount })),
        },
      }),
    onSuccess: (r) => {
      message.success(t('collected', { no: r.receiptNo }));
      setSelected([]);
      setPayNow({});
      setExtras([]);
      setReference('');
      setNote('');
      setError(undefined);
      refresh();
      void openPdf(`/fees/receipts/${r.id}/pdf`);
    },
    onError: (e) => setError(e instanceof ApiError && e.errors ? Object.values(e.errors).flat().join(' ') : (e as Error).message),
  });
  const cancelReceipt = useCancelReceipt(refresh);

  const submit = () => {
    if (!selected.length && !extras.some((e) => e.feeHeadId && e.amount)) return setError(t('nothingSelected'));
    modal.confirm({
      title: `${t('totalToPay')}: ৳ ${taka(total)}`,
      content: `${acc?.student.studentCode} · ${acc?.student.name} · ${t(`methods.${method}`)}`,
      onOk: () => collect.mutateAsync(),
    });
  };

  const dueColumns = [
    { title: t('particulars'), dataIndex: 'label', render: (v: string, r: Due) => <>{v}{r.academicYearId !== acc?.academicYearId && <Tag style={{ marginLeft: 6 }}>{r.year}</Tag>}</> },
    { title: t('dueDate'), dataIndex: 'dueDate', width: 110, render: (v: string) => dayjs(v).format('DD MMM YY') },
    { title: t('amount'), dataIndex: 'amount', align: 'right' as const, width: 95, render: taka },
    { title: t('waiver'), dataIndex: 'waiver', align: 'right' as const, width: 90, render: (v: number) => (v ? taka(v) : '') },
    { title: t('paid'), dataIndex: 'paid', align: 'right' as const, width: 90, render: (v: number) => (v ? taka(v) : '') },
    { title: t('due'), dataIndex: 'due', align: 'right' as const, width: 95, render: (v: number) => <b>{v ? taka(v) : ''}</b> },
    { title: '', dataIndex: 'status', width: 95, render: (v: string) => <Tag color={DUE_COLORS[v]}>{t(`statuses.${v}`)}</Tag> },
    {
      title: t('payNow'),
      width: 120,
      render: (_: unknown, r: Due) =>
        selected.includes(r.id) ? (
          <InputNumber size="small" min={0.01} max={r.due} step={10} value={amountFor(r)} onChange={(v) => setPayNow({ ...payNow, [r.id]: Number(v ?? 0) })} style={{ width: '100%' }} />
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader title={t('collectTitle')} />
      <Card style={{ marginBottom: 16 }}>
        <Row gutter={16}>
          <Col xs={24} md={14}>
            <StudentPicker value={studentId} onChange={setStudentId} placeholder={t('findStudent')} />
          </Col>
          <Col xs={24} md={6}>
            <Select
              allowClear
              style={{ width: '100%' }}
              placeholder={t('year')}
              value={yearId ?? acc?.academicYearId ?? undefined}
              onChange={setYearId}
              options={academic?.years.map((y) => ({ value: y.id, label: y.name }))}
            />
          </Col>
        </Row>
      </Card>

      {!studentId && <Card><Empty description={t('findStudent')} /></Card>}
      {studentId && acc && (
        <Row gutter={16}>
          <Col xs={24} xl={16}>
            <Card loading={account.isFetching && !acc} style={{ marginBottom: 16 }}>
              <Descriptions size="small" column={{ xs: 1, sm: 2, md: 3 }}>
                <Descriptions.Item label="ID">{acc.student.studentCode}</Descriptions.Item>
                <Descriptions.Item label={t('student')}><b>{acc.student.name}</b></Descriptions.Item>
                <Descriptions.Item label={t('mobile')}>{acc.student.guardianMobile || acc.student.mobile}</Descriptions.Item>
                {acc.enrollment && (
                  <>
                    <Descriptions.Item label={t('class')}>{acc.enrollment.class.name}{acc.enrollment.group ? ` (${acc.enrollment.group})` : ''} · {acc.enrollment.year}</Descriptions.Item>
                    <Descriptions.Item label={`${t('section')} / ${t('roll')}`}>{acc.enrollment.section.name} / {acc.enrollment.roll}</Descriptions.Item>
                    <Descriptions.Item label={t('category')}>{acc.enrollment.category?.name ?? '—'} {acc.exempt && <Tag color="purple">{t('exempt')}</Tag>}</Descriptions.Item>
                  </>
                )}
              </Descriptions>
              {acc.exempt && <Alert type="info" showIcon style={{ marginTop: 12 }} message={t('exemptText', { category: acc.enrollment?.category?.name ?? '' })} />}
              {!acc.enrollment && <Alert type="warning" showIcon style={{ marginTop: 12 }} message={t('noEnrollment')} />}
            </Card>

            <Card
              title={t('dues')}
              style={{ marginBottom: 16 }}
              extra={
                <Space>
                  <Button size="small" onClick={() => setSelected(payable.filter((d) => d.dueDate <= today).map((d) => d.id))}>{t('selectAllDue')}</Button>
                </Space>
              }
            >
              <Row gutter={16} style={{ marginBottom: 12 }}>
                <Col span={6}><Statistic title={t('amount')} value={taka(acc.totals.amount)} /></Col>
                <Col span={6}><Statistic title={t('waiver')} value={taka(acc.totals.waiver)} /></Col>
                <Col span={6}><Statistic title={t('paid')} value={taka(acc.totals.paid)} valueStyle={{ color: '#389e0d' }} /></Col>
                <Col span={6}><Statistic title={t('due')} value={taka(addMoney(acc.totals.due, acc.totals.earlierDue))} valueStyle={{ color: '#cf1322' }} /></Col>
              </Row>
              <Table<Due>
                rowKey="id"
                size="small"
                pagination={false}
                scroll={{ x: 760, y: 420 }}
                dataSource={allDues}
                rowClassName={(r) => (r.due === 0 ? 'row-muted' : '')}
                rowSelection={{
                  selectedRowKeys: selected,
                  onChange: (keys) => setSelected(keys as string[]),
                  getCheckboxProps: (r) => ({ disabled: r.due === 0 || !can('fees:collect') }),
                }}
                columns={dueColumns}
              />
            </Card>

            <Card title={t('history')}>
              <Table<ReceiptRow>
                rowKey="id"
                size="small"
                pagination={{ pageSize: 10 }}
                dataSource={acc.receipts}
                columns={[
                  { title: t('receiptNo'), dataIndex: 'receiptNo' },
                  { title: t('date'), dataIndex: 'date', render: (v) => dayjs(v).format('DD MMM YYYY') },
                  { title: t('method'), dataIndex: 'method', render: (v) => t(`methods.${v}`) },
                  { title: t('amount'), dataIndex: 'total', align: 'right', render: taka },
                  { title: '', dataIndex: 'status', render: (v) => (v === 'CANCELLED' ? <Tag color="red">{t('statuses.CANCELLED')}</Tag> : null) },
                  {
                    key: 'a',
                    width: 110,
                    render: (_, r) => (
                      <Space>
                        <Button size="small" icon={<PrinterOutlined />} onClick={() => openPdf(`/fees/receipts/${r.id}/pdf`)} />
                        <Button size="small" onClick={() => openPdf(`/fees/receipts/${r.id}/pdf?lang=bn`)}>বাং</Button>
                        {can('fees:cancel') && r.status === 'ACTIVE' && <Button size="small" danger icon={<StopOutlined />} onClick={() => cancelReceipt(r.id, r.receiptNo)} />}
                      </Space>
                    ),
                  },
                ]}
              />
            </Card>
          </Col>

          <Col xs={24} xl={8}>
            {can('fees:collect') && (
              <Card title={t('payment')} style={{ position: 'sticky', top: 16 }}>
                {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} closable onClose={() => setError(undefined)} />}
                <Typography.Text type="secondary">{t('extras')}</Typography.Text>
                {extras.map((e, i) => (
                  <Space.Compact key={e.key} style={{ width: '100%', marginTop: 6 }}>
                    <Select
                      style={{ width: '45%' }}
                      placeholder={t('feeHead')}
                      value={e.feeHeadId}
                      onChange={(v) => setExtras(extras.map((x, k) => (k === i ? { ...x, feeHeadId: v } : x)))}
                      options={options?.heads.map((h) => ({ value: h.id, label: h.name }))}
                    />
                    <Input style={{ width: '30%' }} placeholder={t('label')} value={e.label} onChange={(ev) => setExtras(extras.map((x, k) => (k === i ? { ...x, label: ev.target.value } : x)))} />
                    <InputNumber style={{ width: '25%' }} min={0.01} placeholder="৳" value={e.amount} onChange={(v) => setExtras(extras.map((x, k) => (k === i ? { ...x, amount: Number(v ?? 0) || undefined } : x)))} />
                    <Button icon={<DeleteOutlined />} onClick={() => setExtras(extras.filter((_, k) => k !== i))} />
                  </Space.Compact>
                ))}
                <Button type="dashed" block size="small" icon={<PlusOutlined />} style={{ margin: '8px 0 16px' }} onClick={() => setExtras([...extras, { key: Date.now() }])}>
                  {t('addExtra')}
                </Button>

                <Row gutter={8}>
                  <Col span={12}>
                    <div className="field-label">{t('date')}</div>
                    <DatePicker style={{ width: '100%' }} value={date} onChange={(d) => d && setDate(d)} allowClear={false} disabledDate={(d) => d.isAfter(dayjs(), 'day')} />
                  </Col>
                  <Col span={12}>
                    <div className="field-label">{t('method')}</div>
                    <Select style={{ width: '100%' }} value={method} onChange={setMethod} options={(options?.methods ?? ['CASH']).map((m) => ({ value: m, label: t(`methods.${m}`) }))} />
                  </Col>
                </Row>
                <div className="field-label" style={{ marginTop: 8 }}>{t('account')}</div>
                <Select style={{ width: '100%' }} value={ledgerId} onChange={setLedgerId} options={options?.cashLedgers.map((l) => ({ value: l.id, label: l.name }))} />
                {method !== 'CASH' && (
                  <>
                    <div className="field-label" style={{ marginTop: 8 }}>{t('reference')}</div>
                    <Input value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} />
                  </>
                )}
                <div className="field-label" style={{ marginTop: 8 }}>{t('note')}</div>
                <Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />

                <Statistic style={{ margin: '16px 0' }} title={t('totalToPay')} prefix="৳" value={taka(total)} valueStyle={{ fontSize: 30, color: '#0f766e' }} />
                <Button type="primary" size="large" block icon={<PrinterOutlined />} loading={collect.isPending} disabled={total <= 0} onClick={submit}>
                  {t('collect')}
                </Button>
              </Card>
            )}
          </Col>
        </Row>
      )}
    </>
  );
}

export default function FeeCollectPage() {
  return (
    <RequirePermission permission="fees:collect">
      <Suspense>
        <CollectContent />
      </Suspense>
    </RequirePermission>
  );
}

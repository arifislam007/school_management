'use client';

import { DeleteOutlined, EyeOutlined, PlusOutlined, PrinterOutlined, StopOutlined } from '@ant-design/icons';
import { VOUCHER_TYPES, type Paginated } from '@school/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Checkbox, Col, DatePicker, Descriptions, Drawer, Input, InputNumber, Modal, Radio, Row, Select, Space, Table, Tag, Typography,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { addMoney, taka, useFileActions, useLedgers, type Ledger } from '@/lib/fees';

type VType = (typeof VOUCHER_TYPES)[number];
interface Row { id: string; voucherNo: string; type: VType; date: string; narration: string | null; party: string | null; amount: number; status: 'POSTED' | 'CANCELLED'; source: string; accounts: string }
interface Detail extends Row {
  createdBy: string | null; createdAt: string; cancelledAt: string | null; cancelledBy: string | null; cancelReason: string | null;
  receipt: { id: string; receiptNo: string } | null;
  lines: { id: string; ledger: { id: string; code: string; name: string; type: string }; debit: number; credit: number; note: string | null }[];
}
interface Line { key: number; ledgerId?: string; amount?: number; debit?: number; credit?: number; note?: string }

const TYPE_COLORS: Record<VType, string> = { RECEIPT: 'green', PAYMENT: 'volcano', CONTRA: 'blue', JOURNAL: 'purple' };

function NewVoucher({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (id: string) => void }) {
  const t = useTranslations('accounts');
  const tc = useTranslations('common');
  const { data: ledgers } = useLedgers();
  const [type, setType] = useState<VType>('PAYMENT');
  const [date, setDate] = useState<Dayjs>(dayjs());
  const [cashLedgerId, setCashLedgerId] = useState<string>();
  const [party, setParty] = useState('');
  const [narration, setNarration] = useState('');
  const [lines, setLines] = useState<Line[]>([{ key: 1 }]);
  const [error, setError] = useState<string>();

  const cash = (ledgers ?? []).filter((l) => l.isCashBank);
  const sideOptions = useMemo(() => {
    const list: Ledger[] = (ledgers ?? []).filter((l) => {
      if (type === 'CONTRA') return l.isCashBank && l.id !== cashLedgerId;
      if (type === 'JOURNAL') return true;
      return !l.isCashBank;
    });
    // Receipts usually go to income, payments to expenses: list those first.
    const first = type === 'RECEIPT' ? 'INCOME' : type === 'PAYMENT' ? 'EXPENSE' : '';
    return [...list.filter((l) => l.type === first), ...list.filter((l) => l.type !== first)].map((l) => ({ value: l.id, label: `${l.code} ${l.name}` }));
  }, [ledgers, type, cashLedgerId]);

  const reset = (next: VType) => {
    setType(next);
    setLines(next === 'JOURNAL' ? [{ key: 1 }, { key: 2 }] : [{ key: 1 }]);
    setCashLedgerId(cash.find((l) => l.systemKey === 'CASH')?.id ?? cash[0]?.id);
    setError(undefined);
  };
  const totalDr = addMoney(...lines.map((l) => l.debit ?? 0));
  const totalCr = addMoney(...lines.map((l) => l.credit ?? 0));
  const total = addMoney(...lines.map((l) => l.amount ?? 0));
  const setLine = (key: number, patch: Partial<Line>) => setLines(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = useMutation({
    mutationFn: () =>
      api<{ id: string; voucherNo: string }>('/accounts/vouchers', {
        method: 'POST',
        body: {
          type,
          date: date.format('YYYY-MM-DD'),
          party,
          narration,
          ...(type === 'JOURNAL'
            ? { lines: lines.filter((l) => l.ledgerId).map((l) => ({ ledgerId: l.ledgerId, debit: l.debit ?? 0, credit: l.credit ?? 0, note: l.note })) }
            : { cashLedgerId, items: lines.filter((l) => l.ledgerId).map((l) => ({ ledgerId: l.ledgerId, amount: l.amount ?? 0, note: l.note })) }),
        },
      }),
    onSuccess: (v) => onSaved(v.id),
    onError: (e) => setError(e instanceof ApiError && e.errors ? Object.values(e.errors).flat().join(' ') : (e as Error).message),
  });

  const sideLabel = type === 'RECEIPT' ? t('incomeLedger') : type === 'PAYMENT' ? t('expenseLedger') : type === 'CONTRA' ? t('toAccount') : t('ledger');
  const cashLabel = type === 'RECEIPT' ? t('receivedInto') : type === 'CONTRA' ? t('moveFrom') : t('paidFrom');

  return (
    <Modal
      open={open}
      width={860}
      title={t('newVoucher')}
      onCancel={onClose}
      onOk={() => save.mutate()}
      okText={tc('save')}
      cancelText={tc('cancel')}
      confirmLoading={save.isPending}
      okButtonProps={{ disabled: type === 'JOURNAL' ? totalDr === 0 || totalDr !== totalCr : total <= 0 }}
      destroyOnClose
      afterOpenChange={(o) => {
        if (!o) return;
        reset('PAYMENT');
        setDate(dayjs());
        setParty('');
        setNarration('');
      }}
    >
      <Radio.Group value={type} onChange={(e) => reset(e.target.value)} optionType="button" buttonStyle="solid" style={{ marginBottom: 8 }}>
        {VOUCHER_TYPES.map((v) => <Radio.Button key={v} value={v}>{t(`types.${v}`)}</Radio.Button>)}
      </Radio.Group>
      <Typography.Paragraph type="secondary">{t(`typeHelp.${type}`)}</Typography.Paragraph>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} closable onClose={() => setError(undefined)} />}
      <Row gutter={12}>
        <Col span={6}><div className="field-label">{t('date')}</div><DatePicker style={{ width: '100%' }} value={date} allowClear={false} onChange={(d) => d && setDate(d)} /></Col>
        {type !== 'JOURNAL' && (
          <Col span={9}><div className="field-label">{cashLabel}</div><Select style={{ width: '100%' }} value={cashLedgerId} onChange={setCashLedgerId} options={cash.map((l) => ({ value: l.id, label: l.name }))} /></Col>
        )}
        <Col span={type === 'JOURNAL' ? 18 : 9}><div className="field-label">{t('party')}</div><Input value={party} maxLength={150} onChange={(e) => setParty(e.target.value)} /></Col>
      </Row>
      <Table<Line>
        style={{ marginTop: 12 }}
        rowKey="key"
        size="small"
        pagination={false}
        dataSource={lines}
        columns={[
          { title: sideLabel, render: (_, l) => <Select showSearch optionFilterProp="label" style={{ width: '100%' }} value={l.ledgerId} onChange={(v) => setLine(l.key, { ledgerId: v })} options={sideOptions} /> },
          { title: t('note'), width: 180, render: (_, l) => <Input value={l.note} maxLength={200} onChange={(e) => setLine(l.key, { note: e.target.value })} /> },
          ...(type === 'JOURNAL'
            ? [
                { title: t('debit'), width: 120, render: (_: unknown, l: Line) => <InputNumber min={0} style={{ width: '100%' }} value={l.debit} onChange={(v) => setLine(l.key, { debit: Number(v ?? 0) || undefined, credit: undefined })} /> },
                { title: t('credit'), width: 120, render: (_: unknown, l: Line) => <InputNumber min={0} style={{ width: '100%' }} value={l.credit} onChange={(v) => setLine(l.key, { credit: Number(v ?? 0) || undefined, debit: undefined })} /> },
              ]
            : [{ title: t('amount'), width: 140, render: (_: unknown, l: Line) => <InputNumber min={0} style={{ width: '100%' }} value={l.amount} onChange={(v) => setLine(l.key, { amount: Number(v ?? 0) || undefined })} /> }]),
          { key: 'x', width: 44, render: (_, l) => lines.length > 1 && <Button size="small" danger icon={<DeleteOutlined />} onClick={() => setLines(lines.filter((x) => x.key !== l.key))} /> },
        ]}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={2}><b>{t('total')}</b>{type === 'JOURNAL' && totalDr !== totalCr && <Tag color="red" style={{ marginLeft: 8 }}>{t('difference')}: {taka(Math.abs(totalDr - totalCr))}</Tag>}</Table.Summary.Cell>
            {type === 'JOURNAL' ? (
              <>
                <Table.Summary.Cell index={1} align="right"><b>{taka(totalDr)}</b></Table.Summary.Cell>
                <Table.Summary.Cell index={2} align="right"><b>{taka(totalCr)}</b></Table.Summary.Cell>
              </>
            ) : (
              <Table.Summary.Cell index={1} align="right"><b>{taka(total)}</b></Table.Summary.Cell>
            )}
            <Table.Summary.Cell index={3} />
          </Table.Summary.Row>
        )}
      />
      <Button type="dashed" size="small" icon={<PlusOutlined />} style={{ marginTop: 8 }} onClick={() => setLines([...lines, { key: Date.now() }])}>{t('addLine')}</Button>
      <div className="field-label" style={{ marginTop: 12 }}>{t('narration')}</div>
      <Input.TextArea rows={2} value={narration} maxLength={500} onChange={(e) => setNarration(e.target.value)} />
    </Modal>
  );
}

function VoucherDrawer({ id, onClose, onChanged }: { id?: string; onClose: () => void; onChanged: () => void }) {
  const t = useTranslations('accounts');
  const { can } = useAuth();
  const { modal, message } = App.useApp();
  const { openPdf } = useFileActions();
  const v = useQuery({ queryKey: ['voucher', id], queryFn: () => api<Detail>(`/accounts/vouchers/${id}`), enabled: Boolean(id) });
  const d = v.data;
  const cancel = () => {
    let reason = '';
    modal.confirm({
      title: `${t('cancel')}: ${d?.voucherNo}`,
      content: <Input.TextArea autoFocus rows={2} placeholder={t('cancelReason')} onChange={(e) => (reason = e.target.value)} />,
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await api(`/accounts/vouchers/${id}/cancel`, { method: 'POST', body: { reason } });
          message.success(t('cancelled'));
          void v.refetch();
          onChanged();
        } catch (e) {
          message.error((e as Error).message);
          throw e;
        }
      },
    });
  };
  return (
    <Drawer
      open={Boolean(id)}
      width={720}
      onClose={onClose}
      title={d ? `${d.voucherNo} · ${t(`types.${d.type}`)}` : ''}
      extra={
        d && (
          <Space>
            <Button icon={<PrinterOutlined />} onClick={() => openPdf(`/accounts/vouchers/${d.id}/pdf`)}>{t('print')}</Button>
            <Button onClick={() => openPdf(`/accounts/vouchers/${d.id}/pdf?lang=bn`)}>বাংলা</Button>
            {can('accounts:cancel') && d.status === 'POSTED' && d.source !== 'FEE_RECEIPT' && <Button danger icon={<StopOutlined />} onClick={cancel}>{t('cancel')}</Button>}
          </Space>
        )
      }
    >
      {d && (
        <>
          {d.status === 'CANCELLED' && <Alert type="error" showIcon style={{ marginBottom: 16 }} message={`${t('statuses.CANCELLED')}: ${d.cancelReason ?? ''}`} description={`${t('cancelledBy')}: ${d.cancelledBy ?? ''} · ${dayjs(d.cancelledAt).format('DD MMM YYYY HH:mm')}`} />}
          <Descriptions size="small" column={2} bordered>
            <Descriptions.Item label={t('date')}>{dayjs(d.date).format('DD MMM YYYY')}</Descriptions.Item>
            <Descriptions.Item label={t('amount')}>৳ {taka(d.amount)}</Descriptions.Item>
            <Descriptions.Item label={t('party')}>{d.party}</Descriptions.Item>
            <Descriptions.Item label={t('source')}>{t(`sources.${d.source}`)}{d.receipt ? ` · ${d.receipt.receiptNo}` : ''}</Descriptions.Item>
            <Descriptions.Item label={t('narration')} span={2}>{d.narration}</Descriptions.Item>
            <Descriptions.Item label={t('createdBy')} span={2}>{d.createdBy} · {dayjs(d.createdAt).format('DD MMM YYYY HH:mm')}</Descriptions.Item>
          </Descriptions>
          <Table
            style={{ marginTop: 16 }}
            rowKey="id"
            size="small"
            pagination={false}
            dataSource={d.lines}
            columns={[
              { title: t('code'), width: 80, render: (_, l) => l.ledger.code },
              { title: t('ledger'), render: (_, l) => <>{l.ledger.name}{l.note && <div style={{ fontSize: 12, color: '#888' }}>{l.note}</div>}</> },
              { title: t('debit'), dataIndex: 'debit', align: 'right', width: 120, render: (x) => (x ? taka(x) : '') },
              { title: t('credit'), dataIndex: 'credit', align: 'right', width: 120, render: (x) => (x ? taka(x) : '') },
            ]}
          />
        </>
      )}
    </Drawer>
  );
}

function VouchersContent() {
  const t = useTranslations('accounts');
  const tc = useTranslations('common');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [q, setQ] = useState<{ page: number; pageSize: number; type?: VType; search: string; from: string; to: string; includeCancelled: boolean }>({
    page: 1, pageSize: 20, search: '', from: dayjs().startOf('month').format('YYYY-MM-DD'), to: dayjs().format('YYYY-MM-DD'), includeCancelled: false,
  });
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string>();
  const list = useQuery({ queryKey: ['vouchers', q], queryFn: () => api<Paginated<Row>>('/accounts/vouchers', { query: q }), placeholderData: keepPreviousData });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['vouchers'] });

  return (
    <>
      <PageHeader title={t('vouchersTitle')} extra={can('accounts:voucher') && <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>{t('newVoucher')}</Button>} />
      <Card>
        <Space wrap style={{ marginBottom: 16 }}>
          <DatePicker.RangePicker value={[dayjs(q.from), dayjs(q.to)]} allowClear={false} onChange={(r) => r && setQ({ ...q, page: 1, from: r[0]!.format('YYYY-MM-DD'), to: r[1]!.format('YYYY-MM-DD') })} />
          <Select allowClear placeholder={t('type')} style={{ width: 200 }} value={q.type} onChange={(type) => setQ({ ...q, type, page: 1 })} options={VOUCHER_TYPES.map((v) => ({ value: v, label: t(`types.${v}`) }))} />
          <Input.Search allowClear placeholder={tc('search')} style={{ width: 240 }} onSearch={(search) => setQ({ ...q, search, page: 1 })} />
          <Checkbox checked={q.includeCancelled} onChange={(e) => setQ({ ...q, includeCancelled: e.target.checked, page: 1 })}>{t('includeCancelled')}</Checkbox>
        </Space>
        <Table<Row>
          rowKey="id"
          size="small"
          loading={list.isFetching}
          dataSource={list.data?.items}
          scroll={{ x: 950 }}
          rowClassName={(r) => (r.status === 'CANCELLED' ? 'row-muted' : '')}
          onRow={(r) => ({ onDoubleClick: () => setOpenId(r.id) })}
          pagination={{ current: q.page, pageSize: q.pageSize, total: list.data?.total, onChange: (page, pageSize) => setQ({ ...q, page, pageSize }) }}
          columns={[
            { title: t('date'), dataIndex: 'date', width: 105, render: (v) => dayjs(v).format('DD MMM YY') },
            { title: t('voucherNo'), dataIndex: 'voucherNo', width: 125 },
            { title: t('type'), dataIndex: 'type', width: 150, render: (v: VType) => <Tag color={TYPE_COLORS[v]}>{t(`types.${v}`)}</Tag> },
            { title: t('accounts'), dataIndex: 'accounts', ellipsis: true },
            { title: t('narration'), render: (_, r) => r.narration || r.party, ellipsis: true },
            { title: t('source'), dataIndex: 'source', width: 120, render: (v) => t(`sources.${v}`) },
            { title: t('amount'), dataIndex: 'amount', width: 110, align: 'right', render: (v) => <b>{taka(v)}</b> },
            { title: '', dataIndex: 'status', width: 90, render: (v) => (v === 'CANCELLED' ? <Tag color="red">{t('statuses.CANCELLED')}</Tag> : null) },
            { key: 'a', width: 50, render: (_, r) => <Button size="small" icon={<EyeOutlined />} onClick={() => setOpenId(r.id)} /> },
          ]}
        />
      </Card>
      <NewVoucher
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(id) => {
          setCreating(false);
          message.success(tc('saved'));
          refresh();
          setOpenId(id);
        }}
      />
      <VoucherDrawer id={openId} onClose={() => setOpenId(undefined)} onChanged={refresh} />
    </>
  );
}

export default function VouchersPage() {
  return (
    <RequirePermission permission="accounts:view">
      <VouchersContent />
    </RequirePermission>
  );
}

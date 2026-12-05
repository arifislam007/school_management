'use client';

import { DollarOutlined, PrinterOutlined, StopOutlined } from '@ant-design/icons';
import type { Paginated } from '@school/shared';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Checkbox, DatePicker, Input, Space, Statistic, Table, Tag } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { Link } from '@/i18n/routing';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { taka, useFileActions } from '@/lib/fees';
import { useCancelReceipt } from '../shared';

interface Row {
  id: string;
  receiptNo: string;
  date: string;
  student: { id: string; studentCode: string; name: string } | null;
  method: string;
  reference: string | null;
  total: number;
  status: 'ACTIVE' | 'CANCELLED';
  receivedBy: string | null;
}

function ReceiptsContent() {
  const t = useTranslations('fees');
  const tc = useTranslations('common');
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { openPdf } = useFileActions();
  const [q, setQ] = useState({ page: 1, pageSize: 20, search: '', from: dayjs().startOf('month').format('YYYY-MM-DD'), to: dayjs().format('YYYY-MM-DD'), includeCancelled: false });
  const list = useQuery({
    queryKey: ['receipts', q],
    queryFn: () => api<Paginated<Row> & { sum: number }>('/fees/receipts', { query: q }),
    placeholderData: keepPreviousData,
  });
  const cancel = useCancelReceipt(() => void queryClient.invalidateQueries({ queryKey: ['receipts'] }));

  return (
    <>
      <PageHeader
        title={t('receiptsTitle')}
        extra={can('fees:collect') && <Link href="/fees/collect"><Button type="primary" icon={<DollarOutlined />}>{t('collectTitle')}</Button></Link>}
      />
      <Card>
        <Space wrap style={{ marginBottom: 16 }}>
          <DatePicker.RangePicker
            value={[dayjs(q.from), dayjs(q.to)]}
            allowClear={false}
            onChange={(r) => r && setQ({ ...q, page: 1, from: r[0]!.format('YYYY-MM-DD'), to: r[1]!.format('YYYY-MM-DD') })}
          />
          <Input.Search allowClear placeholder={`${tc('search')}: ${t('receiptNo')}, ID, ${t('student')}`} style={{ width: 300 }} onSearch={(search) => setQ({ ...q, search, page: 1 })} />
          <Checkbox checked={q.includeCancelled} onChange={(e) => setQ({ ...q, includeCancelled: e.target.checked, page: 1 })}>{t('includeCancelled')}</Checkbox>
          <Statistic title={t('sum')} prefix="৳" value={taka(list.data?.sum)} valueStyle={{ fontSize: 18 }} />
        </Space>
        <Table<Row>
          rowKey="id"
          size="small"
          loading={list.isFetching}
          dataSource={list.data?.items}
          scroll={{ x: 900 }}
          rowClassName={(r) => (r.status === 'CANCELLED' ? 'row-muted' : '')}
          pagination={{ current: q.page, pageSize: q.pageSize, total: list.data?.total, onChange: (page, pageSize) => setQ({ ...q, page, pageSize }) }}
          columns={[
            { title: t('receiptNo'), dataIndex: 'receiptNo', width: 140 },
            { title: t('date'), dataIndex: 'date', width: 110, render: (v) => dayjs(v).format('DD MMM YYYY') },
            {
              title: t('student'),
              render: (_, r) => (r.student ? <Link href={`/fees/collect?student=${r.student.id}`}>{r.student.studentCode} · {r.student.name}</Link> : '—'),
            },
            { title: t('method'), dataIndex: 'method', width: 100, render: (v, r) => <>{t(`methods.${v}`)}{r.reference ? <div style={{ fontSize: 12, color: '#888' }}>{r.reference}</div> : null}</> },
            { title: t('receivedBy'), dataIndex: 'receivedBy', width: 140 },
            { title: t('amount'), dataIndex: 'total', align: 'right', width: 110, render: (v) => <b>{taka(v)}</b> },
            { title: '', dataIndex: 'status', width: 90, render: (v) => (v === 'CANCELLED' ? <Tag color="red">{t('statuses.CANCELLED')}</Tag> : null) },
            {
              key: 'a',
              width: 130,
              render: (_, r) => (
                <Space>
                  <Button size="small" icon={<PrinterOutlined />} onClick={() => openPdf(`/fees/receipts/${r.id}/pdf`)} />
                  <Button size="small" onClick={() => openPdf(`/fees/receipts/${r.id}/pdf?lang=bn`)}>বাং</Button>
                  {can('fees:cancel') && r.status === 'ACTIVE' && <Button size="small" danger icon={<StopOutlined />} onClick={() => cancel(r.id, r.receiptNo)} />}
                </Space>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}

export default function ReceiptsPage() {
  return (
    <RequirePermission permission="fees:view">
      <ReceiptsContent />
    </RequirePermission>
  );
}

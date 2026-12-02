'use client';

import type { Paginated } from '@school/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Card, DatePicker, Input, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api } from '@/lib/api';

/* eslint-disable @typescript-eslint/no-explicit-any */
const COLOR = { QUEUED: 'default', SENT: 'blue', DELIVERED: 'green', FAILED: 'red' } as const;

function Messages({ batchId }: { batchId?: string }) {
  const t = useTranslations('sms');
  const tc = useTranslations('common');
  const [q, setQ] = useState<Record<string, any>>({ page: 1, pageSize: 50, batchId });
  const { data, isFetching } = useQuery({
    queryKey: ['sms', 'messages', q],
    queryFn: () => api<Paginated<any>>('/sms/messages', { query: q }),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (query.state.data?.items.some((m: any) => m.status === 'QUEUED') ? 3000 : false),
  });
  const set = (patch: Record<string, any>) => setQ({ ...q, ...patch, page: 1 });
  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <Input.Search allowClear placeholder={tc('search')} style={{ width: 220 }} onSearch={(search) => set({ search })} />
        <Select allowClear placeholder={t('status')} style={{ width: 140 }} onChange={(status) => set({ status })} options={Object.keys(COLOR).map((s) => ({ value: s, label: t(`statuses.${s}` as 'statuses.SENT') }))} />
        <Select
          allowClear
          placeholder={t('type')}
          style={{ width: 140 }}
          onChange={(recipientType) => set({ recipientType })}
          options={[
            { value: 'STUDENT', label: t('students') },
            { value: 'STAFF', label: t('staff') },
            { value: 'NUMBER', label: t('numbers') },
          ]}
        />
        <DatePicker.RangePicker onChange={(r) => set({ from: r?.[0]?.format('YYYY-MM-DD'), to: r?.[1]?.format('YYYY-MM-DD') })} />
      </Space>
      <Table
        size="small"
        rowKey="id"
        loading={isFetching}
        dataSource={data?.items}
        scroll={{ x: 900 }}
        pagination={{ current: q.page, pageSize: q.pageSize, total: data?.total, onChange: (page) => setQ({ ...q, page }) }}
        columns={[
          { title: '', dataIndex: 'createdAt', width: 140, render: (v) => dayjs(v).format('DD MMM, HH:mm') },
          { title: t('name'), dataIndex: 'recipientName' },
          { title: t('mobile'), dataIndex: 'mobile', width: 120 },
          { title: t('message'), dataIndex: 'body', render: (v) => <Typography.Paragraph style={{ margin: 0 }} ellipsis={{ rows: 2, expandable: true }}>{v}</Typography.Paragraph> },
          { title: '#', dataIndex: 'segments', width: 45 },
          {
            title: t('status'),
            dataIndex: 'status',
            width: 140,
            render: (v: keyof typeof COLOR, r: any) => (
              <>
                <Tag color={COLOR[v]}>{t(`statuses.${v}`)}</Tag>
                {r.error && <div><Typography.Text type="danger" style={{ fontSize: 11 }}>{r.error}</Typography.Text></div>}
              </>
            ),
          },
        ]}
      />
    </>
  );
}

function Batches() {
  const t = useTranslations('sms');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string>();
  const { data, isFetching } = useQuery({ queryKey: ['sms', 'batches', page], queryFn: () => api<Paginated<any>>('/sms/batches', { query: { page, pageSize: 20 } }) });
  return (
    <Table
      size="small"
      rowKey="id"
      loading={isFetching}
      dataSource={data?.items}
      scroll={{ x: 700 }}
      pagination={{ current: page, pageSize: 20, total: data?.total, onChange: setPage }}
      expandable={{ expandedRowKeys: open ? [open] : [], onExpand: (exp, r) => setOpen(exp ? r.id : undefined), expandedRowRender: (r) => <Messages batchId={r.id} /> }}
      columns={[
        { title: '', dataIndex: 'createdAt', width: 140, render: (v) => dayjs(v).format('DD MMM, HH:mm') },
        { title: t('title'), dataIndex: 'title' },
        { title: t('kind'), dataIndex: 'kind', width: 100 },
        { title: t('total'), dataIndex: 'totalRecipients', width: 80 },
        { title: t('statuses.SENT'), dataIndex: 'sentCount', width: 80 },
        { title: t('failed'), dataIndex: 'failedCount', width: 80, render: (v) => (v ? <Typography.Text type="danger">{v}</Typography.Text> : v) },
      ]}
    />
  );
}

export default function SmsLogsPage() {
  const t = useTranslations('sms');
  return (
    <RequirePermission permission="sms:view">
      <PageHeader title={t('logs')} />
      <Card>
        <Tabs
          destroyInactiveTabPane
          items={[
            { key: 'messages', label: t('messages'), children: <Messages /> },
            { key: 'batches', label: t('batches'), children: <Batches /> },
          ]}
        />
      </Card>
    </RequirePermission>
  );
}

'use client';

import type { Paginated } from '@school/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Card, Col, DatePicker, Input, Row, Select, Space, Table, Tag, Typography } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api } from '@/lib/api';
import type { AuditRow } from '@/lib/types';

const ACTION_COLORS = { CREATE: 'green', UPDATE: 'blue', DELETE: 'red', LOGIN: 'cyan', LOGIN_FAILED: 'volcano', LOGOUT: 'default' } as const;

function Json({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <Typography.Text type="secondary">—</Typography.Text>;
  return (
    <pre style={{ margin: 0, maxHeight: 300, overflow: 'auto', fontSize: 12, background: '#fafafa', padding: 8 }}>
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function AuditContent() {
  const t = useTranslations();
  const [query, setQuery] = useState({
    page: 1,
    pageSize: 20,
    search: '',
    action: '',
    from: '',
    to: '',
  });

  const { data, isFetching } = useQuery({
    queryKey: ['audit', query],
    queryFn: () => api<Paginated<AuditRow>>('/audit-logs', { query }),
    placeholderData: keepPreviousData,
  });

  const onRange = (range: [Dayjs | null, Dayjs | null] | null) =>
    setQuery((q) => ({
      ...q,
      page: 1,
      from: range?.[0]?.startOf('day').toISOString() ?? '',
      to: range?.[1]?.endOf('day').toISOString() ?? '',
    }));

  return (
    <>
      <PageHeader title={t('audit.title')} />
      <Card>
        <Space wrap style={{ marginBottom: 16 }}>
          <Input.Search
            allowClear
            placeholder={t('common.search')}
            onSearch={(search) => setQuery((q) => ({ ...q, search, page: 1 }))}
            style={{ width: 220 }}
          />
          <Select
            style={{ width: 160 }}
            value={query.action}
            onChange={(action) => setQuery((q) => ({ ...q, action, page: 1 }))}
            options={[
              { value: '', label: `${t('audit.action')}: ${t('common.all')}` },
              { value: 'CREATE', label: 'CREATE' },
              { value: 'UPDATE', label: 'UPDATE' },
              { value: 'DELETE', label: 'DELETE' },
              { value: 'LOGIN', label: 'LOGIN' },
              { value: 'LOGIN_FAILED', label: 'LOGIN_FAILED' },
              { value: 'LOGOUT', label: 'LOGOUT' },
            ]}
          />
          <DatePicker.RangePicker onChange={onRange} />
        </Space>
        <Table<AuditRow>
          rowKey="id"
          size="small"
          loading={isFetching}
          dataSource={data?.items}
          scroll={{ x: 800 }}
          pagination={{
            current: query.page,
            pageSize: query.pageSize,
            total: data?.total,
            onChange: (page, pageSize) => setQuery((q) => ({ ...q, page, pageSize })),
          }}
          expandable={{
            expandedRowRender: (row) => (
              <Row gutter={16}>
                <Col xs={24} md={12}>
                  <Typography.Text strong>{t('audit.before')}</Typography.Text>
                  <Json value={row.before} />
                </Col>
                <Col xs={24} md={12}>
                  <Typography.Text strong>{t('audit.after')}</Typography.Text>
                  <Json value={row.after} />
                </Col>
              </Row>
            ),
          }}
          columns={[
            { title: t('audit.time'), dataIndex: 'createdAt', render: (v: string) => dayjs(v).format('DD MMM YYYY, HH:mm:ss') },
            { title: t('audit.actor'), dataIndex: 'actorName' },
            { title: t('audit.module'), dataIndex: 'module' },
            { title: t('audit.entity'), dataIndex: 'entity' },
            {
              title: t('audit.action'),
              dataIndex: 'action',
              render: (v: AuditRow['action']) => <Tag color={ACTION_COLORS[v]}>{v}</Tag>,
            },
            { title: 'IP', dataIndex: 'ip' },
          ]}
        />
      </Card>
    </>
  );
}

export default function AuditPage() {
  return (
    <RequirePermission permission="audit:view">
      <AuditContent />
    </RequirePermission>
  );
}

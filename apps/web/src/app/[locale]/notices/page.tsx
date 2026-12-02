'use client';

import { FilePdfOutlined } from '@ant-design/icons';
import type { Paginated } from '@school/shared';
import { useQuery } from '@tanstack/react-query';
import { Button, Card, Empty, List, Pagination, Space, Typography } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link } from '@/i18n/routing';
import { api, apiUrl } from '@/lib/api';

interface PublicNotice {
  id: string;
  title: string;
  heading: string | null;
  body: string | null;
  publishDate: string;
  hasPdf: boolean;
}

/** Public notice board: no login needed. */
export default function PublicNoticesPage() {
  const t = useTranslations('notice');
  const [page, setPage] = useState(1);
  const { data: inst } = useQuery({ queryKey: ['institute', 'public'], queryFn: () => api<{ name: string }>('/institute/public') });
  const { data, isLoading } = useQuery({
    queryKey: ['public-notices', page],
    queryFn: () => api<Paginated<PublicNotice>>('/public/notices', { query: { page, pageSize: 10 } }),
  });

  return (
    <div style={{ minHeight: '100vh', background: '#f5f7f8', padding: '32px 16px' }}>
      <div style={{ maxWidth: 820, margin: '0 auto' }}>
        <Space direction="vertical" style={{ width: '100%', marginBottom: 16 }}>
          <Typography.Title level={3} style={{ margin: 0 }}>{inst?.name}</Typography.Title>
          <Typography.Title level={4} style={{ margin: 0, color: '#0f766e' }}>{t('publicTitle')}</Typography.Title>
        </Space>
        <Card>
          <List
            loading={isLoading}
            dataSource={data?.items}
            locale={{ emptyText: <Empty description={t('noNotices')} /> }}
            renderItem={(n) => (
              <List.Item
                extra={
                  n.hasPdf && (
                    <a href={apiUrl(`/public/notices/${n.id}/pdf`)} target="_blank" rel="noopener noreferrer">
                      <Button icon={<FilePdfOutlined />}>{t('viewPdf')}</Button>
                    </a>
                  )
                }
              >
                <List.Item.Meta
                  title={n.title}
                  description={
                    <>
                      <Typography.Text type="secondary">{dayjs(n.publishDate).format('DD MMMM YYYY')}</Typography.Text>
                      {n.heading && <div><Typography.Text strong>{n.heading}</Typography.Text></div>}
                      {n.body && <Typography.Paragraph style={{ whiteSpace: 'pre-line', marginTop: 8 }} ellipsis={{ rows: 4, expandable: true }}>{n.body}</Typography.Paragraph>}
                    </>
                  }
                />
              </List.Item>
            )}
          />
          {data && data.total > data.pageSize && (
            <Pagination style={{ marginTop: 16, textAlign: 'center' }} current={page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
          )}
        </Card>
        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <Link href="/login">{t('back')}</Link>
        </div>
      </div>
    </div>
  );
}

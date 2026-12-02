'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, Space, Typography } from 'antd';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { api, apiUrl } from '@/lib/api';

interface PublicInstitute {
  name: string;
  nameBn?: string | null;
  eiin?: string | null;
  hasLogo: boolean;
}

/** Card used by the login and password pages, headed by the school's name and logo. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data } = useQuery({
    queryKey: ['institute', 'public'],
    queryFn: () => api<PublicInstitute>('/institute/public'),
    staleTime: 5 * 60_000,
  });
  const name = (locale === 'bn' && data?.nameBn) || data?.name;

  return (
    <div className="auth-page">
      <Card className="auth-card">
        <Space direction="vertical" align="center" style={{ width: '100%', marginBottom: 16 }}>
          {data?.hasLogo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={apiUrl('/institute/public/logo')} alt="" style={{ height: 64 }} />
          )}
          <Typography.Title level={4} style={{ margin: 0, textAlign: 'center' }}>
            {name ?? t('app.title')}
          </Typography.Title>
          {data?.eiin && <Typography.Text type="secondary">EIIN: {data.eiin}</Typography.Text>}
          <Typography.Text strong>{title}</Typography.Text>
        </Space>
        {children}
      </Card>
    </div>
  );
}

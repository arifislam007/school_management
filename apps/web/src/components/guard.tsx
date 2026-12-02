'use client';

import { Button, Result } from 'antd';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { useAuth } from '@/lib/auth';

/** Shows a 403 page instead of the content when the user lacks the permission. */
export function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { can } = useAuth();
  const t = useTranslations('common');
  if (can(permission)) return <>{children}</>;
  return (
    <Result
      status="403"
      title="403"
      subTitle="You do not have permission to view this page."
      extra={
        <Link href="/dashboard">
          <Button type="primary">{t('backToDashboard')}</Button>
        </Link>
      }
    />
  );
}

export function PageHeader({ title, extra }: { title: string; extra?: ReactNode }) {
  return (
    <div className="page-header">
      <h1>{title}</h1>
      {extra}
    </div>
  );
}

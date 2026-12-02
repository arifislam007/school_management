'use client';

import { Button, Result } from 'antd';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { COMING_SOON_ICON } from '@/lib/nav';

/** Placeholder for modules that are built in later phases. */
export default function ComingSoonPage() {
  const t = useTranslations('common');
  return (
    <Result
      icon={COMING_SOON_ICON}
      title={t('comingSoon')}
      subTitle={t('comingSoonText')}
      extra={
        <Link href="/dashboard">
          <Button type="primary">{t('backToDashboard')}</Button>
        </Link>
      }
    />
  );
}

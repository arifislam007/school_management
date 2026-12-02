'use client';

import { CreditCardOutlined } from '@ant-design/icons';
import { PAYMENT_PROVIDERS } from '@school/shared';
import { useQuery } from '@tanstack/react-query';
import { Alert, App, Button, Input, Space, Typography } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { api } from '@/lib/api';

/** Page frame for the public admission pages (no login, no side menu). */
export function PublicShell({ title, children }: { title: string; children: ReactNode }) {
  const t = useTranslations('admission');
  const { data: inst } = useQuery({ queryKey: ['institute', 'public'], queryFn: () => api<{ name: string }>('/institute/public') });
  return (
    <div style={{ minHeight: '100vh', background: '#f5f7f8', padding: '32px 16px' }}>
      <div style={{ maxWidth: 860, margin: '0 auto' }}>
        <Space direction="vertical" style={{ width: '100%', marginBottom: 16 }}>
          <Typography.Title level={3} style={{ margin: 0 }}>{inst?.name}</Typography.Title>
          <Typography.Title level={4} style={{ margin: 0, color: '#0f766e' }}>{title}</Typography.Title>
        </Space>
        {children}
        <Space style={{ justifyContent: 'center', width: '100%', marginTop: 16 }} split="·">
          <Link href="/admission">{t('apply')}</Link>
          <Link href="/admission/status">{t('checkStatus')}</Link>
          <Link href="/notices">{t('notices')}</Link>
          <Link href="/login">{t('login')}</Link>
        </Space>
      </div>
    </div>
  );
}

export type ApplicationStatus = 'SUBMITTED' | 'PAID' | 'APPROVED' | 'REJECTED' | 'CONVERTED';
export const STATUS_COLORS: Record<ApplicationStatus, string> = { SUBMITTED: 'gold', PAID: 'blue', APPROVED: 'cyan', REJECTED: 'red', CONVERTED: 'green' };

const KEY_STORE = 'admission-keys';

/** The private key is shown once; we also keep it in this browser so the applicant can pay later. */
export function rememberKey(applicationNo: string, accessKey: string) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY_STORE) || '{}') as Record<string, string>;
    all[applicationNo] = accessKey;
    localStorage.setItem(KEY_STORE, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}
export function rememberedKey(applicationNo: string): string {
  try {
    return (JSON.parse(localStorage.getItem(KEY_STORE) || '{}') as Record<string, string>)[applicationNo] ?? '';
  } catch {
    return '';
  }
}

/** Pay the fee: choose a method, the browser goes to the provider's page. */
export function PaySection({ applicationNo, fee, initialKey }: { applicationNo: string; fee: number; initialKey?: string }) {
  const t = useTranslations('admission');
  const { message } = App.useApp();
  const [key, setKey] = useState(initialKey ?? '');
  const [busy, setBusy] = useState<string>();
  useEffect(() => {
    if (!initialKey) setKey(rememberedKey(applicationNo));
  }, [applicationNo, initialKey]);

  const pay = async (provider: string) => {
    setBusy(provider);
    try {
      const r = await api<{ redirectUrl: string }>('/public/admission/pay', { method: 'POST', body: { applicationNo, accessKey: key.trim(), provider } });
      window.location.href = r.redirectUrl;
    } catch (e) {
      message.error((e as Error).message);
      setBusy(undefined);
    }
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Typography.Text strong>{t('payFee', { fee })}</Typography.Text>
      {!initialKey && (
        <Input.Password placeholder={t('accessKey')} value={key} onChange={(e) => setKey(e.target.value)} style={{ maxWidth: 360 }} />
      )}
      <Space wrap>
        {PAYMENT_PROVIDERS.map((p) => (
          <Button key={p} icon={<CreditCardOutlined />} type={p === 'SSLCOMMERZ' ? 'primary' : 'default'} loading={busy === p} disabled={!key.trim() || (busy !== undefined && busy !== p)} onClick={() => pay(p)}>
            {t(`providers.${p}`)}
          </Button>
        ))}
      </Space>
      <Alert type="info" showIcon message={t('payHelp')} />
    </Space>
  );
}

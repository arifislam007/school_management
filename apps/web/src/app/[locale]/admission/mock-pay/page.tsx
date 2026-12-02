'use client';

import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Descriptions, Result, Space } from 'antd';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Suspense, useState } from 'react';
import { useRouter } from '@/i18n/routing';
import { api } from '@/lib/api';
import { PublicShell } from '../shared';

interface MockInfo { tranId: string; amount: number; status: string; applicationNo: string }

/** Stand-in for a payment provider's page, for trying the admission flow without real money. */
function MockPayContent() {
  const t = useTranslations('admission');
  const router = useRouter();
  const tran = useSearchParams().get('tran') ?? '';
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const { data, error: loadError } = useQuery({
    queryKey: ['mock-pay', tran],
    queryFn: () => api<MockInfo>(`/public/admission/payments/mock/${encodeURIComponent(tran)}`),
    enabled: Boolean(tran),
    retry: false,
  });

  const finish = async (status: 'PAID' | 'FAILED') => {
    setBusy(status);
    try {
      const r = await api<{ ok: boolean; applicationNo: string | null }>('/public/admission/payments/mock/complete', { method: 'POST', body: { tranId: tran, status } });
      router.push(`/admission/status?no=${r.applicationNo ?? data?.applicationNo ?? ''}&paid=${r.ok ? 1 : 0}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(undefined);
    }
  };

  const problem = (loadError as Error | null)?.message ?? error;
  return (
    <PublicShell title={t('mockTitle')}>
      <Card>
        <Alert type="warning" showIcon message={t('mockWarning')} style={{ marginBottom: 16 }} />
        {problem && <Alert type="error" showIcon message={problem} style={{ marginBottom: 16 }} />}
        {data && data.status !== 'INITIATED' && (
          <Result status="info" title={t('mockDone')} extra={<Button onClick={() => router.push(`/admission/status?no=${data.applicationNo}`)}>{t('checkStatus')}</Button>} />
        )}
        {data && data.status === 'INITIATED' && (
          <>
            <Descriptions bordered column={1} style={{ marginBottom: 24 }}>
              <Descriptions.Item label={t('applicationNo')}>{data.applicationNo}</Descriptions.Item>
              <Descriptions.Item label={t('amount')}>{data.amount} ৳</Descriptions.Item>
              <Descriptions.Item label={t('transaction')}>{data.tranId}</Descriptions.Item>
            </Descriptions>
            <Space>
              <Button type="primary" loading={busy === 'PAID'} disabled={Boolean(busy)} onClick={() => finish('PAID')}>{t('mockPay')}</Button>
              <Button danger loading={busy === 'FAILED'} disabled={Boolean(busy)} onClick={() => finish('FAILED')}>{t('mockCancel')}</Button>
            </Space>
          </>
        )}
      </Card>
    </PublicShell>
  );
}

export default function MockPayPage() {
  return (
    <Suspense>
      <MockPayContent />
    </Suspense>
  );
}

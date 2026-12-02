'use client';

import { statusLookupSchema } from '@school/shared';
import { Alert, Button, Card, Descriptions, Form, Input, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Suspense, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { PaySection, PublicShell, STATUS_COLORS, type ApplicationStatus } from '../shared';

interface StatusResult {
  applicationNo: string;
  name: string;
  class: string;
  circular: string;
  status: ApplicationStatus;
  fee: number;
  paidAt: string | null;
  hasPhoto: boolean;
  studentCode: string | null;
  note: string | null;
  submittedAt: string;
}

function StatusContent() {
  const t = useTranslations('admission');
  const params = useSearchParams();
  const [form] = Form.useForm();
  const [result, setResult] = useState<StatusResult>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const paid = params.get('paid');

  useEffect(() => {
    const no = params.get('no');
    if (no) form.setFieldsValue({ applicationNo: no });
  }, [params, form]);

  const lookup = async () => {
    const parsed = statusLookupSchema.safeParse(form.getFieldsValue());
    if (!parsed.success) {
      form.setFields(parsed.error.issues.map((i) => ({ name: String(i.path[0]), errors: [i.message] })));
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      setResult(await api<StatusResult>('/public/admission/status', { method: 'POST', body: parsed.data }));
    } catch (e) {
      setResult(undefined);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PublicShell title={t('statusTitle')}>
      {paid === '1' && <Alert type="success" showIcon message={t('paidOk')} style={{ marginBottom: 16 }} />}
      {paid === '0' && <Alert type="error" showIcon message={t('paidFailed')} style={{ marginBottom: 16 }} />}
      <Card>
        <Form form={form} layout="inline" onFinish={lookup} style={{ rowGap: 12 }}>
          <Form.Item name="applicationNo" label={t('applicationNo')}><Input maxLength={30} /></Form.Item>
          <Form.Item name="mobile" label={t('mobile')}><Input inputMode="tel" maxLength={14} placeholder="01XXXXXXXXX" /></Form.Item>
          <Button type="primary" htmlType="submit" loading={busy}>{t('check')}</Button>
        </Form>
        {error && <Alert type="error" showIcon message={error} style={{ marginTop: 16 }} />}
        {result && (
          <>
            <Descriptions bordered column={{ xs: 1, sm: 2 }} size="middle" style={{ marginTop: 24 }}>
              <Descriptions.Item label={t('applicationNo')}>{result.applicationNo}</Descriptions.Item>
              <Descriptions.Item label={t('statusLabel')}><Tag color={STATUS_COLORS[result.status]}>{t(`statuses.${result.status}`)}</Tag></Descriptions.Item>
              <Descriptions.Item label={t('applicant')}>{result.name}</Descriptions.Item>
              <Descriptions.Item label={t('classLabel')}>{result.class}</Descriptions.Item>
              <Descriptions.Item label={t('circular')}>{result.circular}</Descriptions.Item>
              <Descriptions.Item label={t('fee')}>
                {result.fee} ৳{result.paidAt ? ` (${t('paidOn', { date: dayjs(result.paidAt).format('DD MMM YYYY') })})` : ''}
              </Descriptions.Item>
              <Descriptions.Item label={t('submittedAt')}>{dayjs(result.submittedAt).format('DD MMM YYYY, h:mm A')}</Descriptions.Item>
              {result.studentCode && (
                <Descriptions.Item label={t('studentId')}><Typography.Text strong>{result.studentCode}</Typography.Text></Descriptions.Item>
              )}
            </Descriptions>
            {result.status === 'REJECTED' && result.note && <Alert type="error" showIcon style={{ marginTop: 16 }} message={t('rejectedReason', { note: result.note })} />}
            {result.status === 'CONVERTED' && <Alert type="success" showIcon style={{ marginTop: 16 }} message={t('admittedHelp')} />}
            {result.status === 'SUBMITTED' && result.fee > 0 && (
              <div style={{ marginTop: 24 }}>
                <PaySection applicationNo={result.applicationNo} fee={result.fee} />
              </div>
            )}
          </>
        )}
      </Card>
    </PublicShell>
  );
}

export default function AdmissionStatusPage() {
  return (
    <Suspense>
      <StatusContent />
    </Suspense>
  );
}

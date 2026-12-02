'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordSchema, type ForgotPasswordInput } from '@school/shared';
import { Alert, Button, Form, Input, Typography } from 'antd';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { AuthCard } from '@/components/auth-card';
import { Link } from '@/i18n/routing';
import { api } from '@/lib/api';
import { applyServerErrors, Field } from '@/lib/form';

export default function ForgotPasswordPage() {
  const t = useTranslations('auth');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string>();
  const form = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { username: '' },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setError(undefined);
    try {
      await api('/auth/forgot-password', { method: 'POST', body: values, noRetry: true });
      setSent(true);
    } catch (err) {
      setError(applyServerErrors(err, form.setError));
    }
  });

  return (
    <AuthCard title={t('forgotTitle')}>
      {sent ? (
        <Alert type="success" message={t('forgotSent')} showIcon />
      ) : (
        <Form layout="vertical" onFinish={onSubmit} requiredMark={false}>
          <Typography.Paragraph type="secondary">{t('forgotHelp')}</Typography.Paragraph>
          {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
          <Field control={form.control} name="username" label={t('username')} render={(f) => <Input {...f} />} />
          <Button type="primary" htmlType="submit" block loading={form.formState.isSubmitting}>
            {t('sendRequest')}
          </Button>
        </Form>
      )}
      <div style={{ textAlign: 'center', marginTop: 16 }}>
        <Link href="/login">{t('backToLogin')}</Link>
      </div>
    </AuthCard>
  );
}

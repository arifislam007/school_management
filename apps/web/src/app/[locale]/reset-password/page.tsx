'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { strongPassword } from '@school/shared';
import { Alert, Button, Form } from 'antd';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AuthCard } from '@/components/auth-card';
import { NewPasswordFields } from '@/components/new-password-fields';
import { Link } from '@/i18n/routing';
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/form';

function ResetPasswordForm() {
  const t = useTranslations('auth');
  const token = useSearchParams().get('token') ?? '';
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string>();

  const schema = z
    .object({ newPassword: strongPassword, confirmPassword: z.string() })
    .refine((v) => v.newPassword === v.confirmPassword, {
      path: ['confirmPassword'],
      message: t('passwordMismatch'),
    });
  type Values = z.infer<typeof schema>;
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setError(undefined);
    try {
      await api('/auth/reset-password', {
        method: 'POST',
        body: { token, newPassword: values.newPassword },
        noRetry: true,
      });
      setDone(true);
    } catch (err) {
      setError(applyServerErrors(err, form.setError));
    }
  });

  return (
    <AuthCard title={t('resetTitle')}>
      {done ? (
        <Alert type="success" message={t('resetDone')} showIcon />
      ) : (
        <Form layout="vertical" onFinish={onSubmit} requiredMark={false}>
          {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
          <NewPasswordFields control={form.control} />
          <Button type="primary" htmlType="submit" block loading={form.formState.isSubmitting} disabled={!token}>
            {t('changePassword')}
          </Button>
        </Form>
      )}
      <div style={{ textAlign: 'center', marginTop: 16 }}>
        <Link href="/login">{t('backToLogin')}</Link>
      </div>
    </AuthCard>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPasswordForm />
    </Suspense>
  );
}

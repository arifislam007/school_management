'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { strongPassword } from '@school/shared';
import { Alert, App, Button, Card, Form, Input } from 'antd';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PageHeader } from '@/components/guard';
import { NewPasswordFields } from '@/components/new-password-fields';
import { SignatureBox } from '@/components/signature-box';
import { useRouter } from '@/i18n/routing';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { applyServerErrors, Field } from '@/lib/form';

export default function ChangePasswordPage() {
  const t = useTranslations('auth');
  const ts = useTranslations('signature');
  const { user, clear } = useAuth();
  const { message } = App.useApp();
  const router = useRouter();
  const [error, setError] = useState<string>();

  const schema = z
    .object({ currentPassword: z.string().min(1), newPassword: strongPassword, confirmPassword: z.string() })
    .refine((v) => v.newPassword === v.confirmPassword, {
      path: ['confirmPassword'],
      message: t('passwordMismatch'),
    });
  type Values = z.infer<typeof schema>;
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const onSubmit = form.handleSubmit(async ({ currentPassword, newPassword }) => {
    setError(undefined);
    try {
      await api('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
      message.success(t('passwordChanged'));
      // The server signs the user out everywhere after a password change.
      clear();
      router.replace('/login');
    } catch (err) {
      setError(applyServerErrors(err, form.setError));
    }
  });

  return (
    <>
      <PageHeader title={t('changePassword')} />
      <Card style={{ maxWidth: 480 }}>
        {user?.mustChangePassword && <Alert type="warning" showIcon message={t('mustChange')} style={{ marginBottom: 16 }} />}
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form layout="vertical" onFinish={onSubmit}>
          <Field
            control={form.control}
            name="currentPassword"
            label={t('currentPassword')}
            required
            render={(f) => <Input.Password {...f} autoComplete="current-password" />}
          />
          <NewPasswordFields control={form.control} />
          <Button type="primary" htmlType="submit" loading={form.formState.isSubmitting}>
            {t('changePassword')}
          </Button>
        </Form>
      </Card>
      {!user?.mustChangePassword && (
        <Card title={ts('myTitle')} style={{ maxWidth: 480, marginTop: 16 }}>
          <SignatureBox path="/users/me/signature" editable />
        </Card>
      )}
    </>
  );
}

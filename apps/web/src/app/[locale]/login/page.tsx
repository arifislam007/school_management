'use client';

import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type LoginInput } from '@school/shared';
import { Alert, Button, Form, Input } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { AuthCard } from '@/components/auth-card';
import { Link, useRouter } from '@/i18n/routing';
import { useAuth } from '@/lib/auth';
import { applyServerErrors, Field } from '@/lib/form';

/** Where to go after login: the page the user asked for, only if it is a page of this site. */
function nextPath(): string {
  const next = new URLSearchParams(window.location.search).get('next') ?? '';
  // A single leading slash only: "//evil.com" or "/\evil.com" would leave the site.
  return /^\/(?![/\\])/.test(next) && !next.startsWith('/login') ? next : '/dashboard';
}

export default function LoginPage() {
  const t = useTranslations('auth');
  const tp = useTranslations('public');
  const router = useRouter();
  const { login, status } = useAuth();
  const [error, setError] = useState<string>();
  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: '', password: '' },
  });

  useEffect(() => {
    if (status === 'authenticated') router.replace(nextPath());
  }, [status, router]);

  const onSubmit = form.handleSubmit(async (values) => {
    setError(undefined);
    try {
      const user = await login(values);
      router.replace(user.mustChangePassword ? '/change-password' : nextPath());
    } catch (err) {
      setError(applyServerErrors(err, form.setError));
    }
  });

  return (
    <AuthCard title={t('login')}>
      {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
      <Form layout="vertical" onFinish={onSubmit} requiredMark={false}>
        <Field
          control={form.control}
          name="username"
          label={t('username')}
          render={(f) => <Input {...f} prefix={<UserOutlined />} autoComplete="username" autoFocus size="large" />}
        />
        <Field
          control={form.control}
          name="password"
          label={t('password')}
          render={(f) => (
            <Input.Password {...f} prefix={<LockOutlined />} autoComplete="current-password" size="large" />
          )}
        />
        <Button type="primary" htmlType="submit" block size="large" loading={form.formState.isSubmitting}>
          {t('login')}
        </Button>
        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <Link href="/forgot-password">{t('forgotPassword')}</Link>
        </div>
        <div style={{ textAlign: 'center', marginTop: 8, display: 'flex', gap: 16, justifyContent: 'center' }}>
          <Link href="/admission">{tp('admissionTitle')}</Link>
          <Link href="/notices">{tp('noticesTitle')}</Link>
        </div>
      </Form>
    </AuthCard>
  );
}

'use client';

import { Spin } from 'antd';
import { useEffect, type ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { usePathname, useRouter } from '@/i18n/routing';
import { useAuth } from '@/lib/auth';

/** Everything in this group requires a logged-in user. */
export default function ProtectedLayout({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const mustChange = Boolean(user?.mustChangePassword) && pathname !== '/change-password';

  useEffect(() => {
    if (status === 'anonymous') {
      // Come back here after logging in.
      const next = pathname + window.location.search;
      router.replace(next && next !== '/dashboard' ? `/login?next=${encodeURIComponent(next)}` : '/login');
    } else if (mustChange) router.replace('/change-password');
  }, [status, mustChange, router, pathname]);

  if (status !== 'authenticated' || mustChange) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <Spin size="large" />
      </div>
    );
  }
  return <AppShell>{children}</AppShell>;
}

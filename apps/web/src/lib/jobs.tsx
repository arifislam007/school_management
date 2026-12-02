'use client';

import { useQuery } from '@tanstack/react-query';
import { App, Button } from 'antd';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';
import { api } from './api';

export interface JobRow {
  id: string;
  type: string;
  title: string | null;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  progress: number;
  error: string | null;
  result: Record<string, unknown> | null;
  hasFile: boolean;
  fileName: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export const isActiveJob = (j?: JobRow) => j?.status === 'QUEUED' || j?.status === 'RUNNING';

/** Polls one job every 1.5 s until it finishes. */
export function useJob(id?: string) {
  return useQuery({
    queryKey: ['job', id],
    queryFn: () => api<JobRow>(`/jobs/${id}`),
    enabled: Boolean(id),
    refetchInterval: (q) => (isActiveJob(q.state.data) || !q.state.data ? 1500 : false),
  });
}

/** Message shown after starting a background export, with a link to My downloads. */
export function useJobStartedNotice() {
  const t = useTranslations('jobs');
  const { notification } = App.useApp();
  const router = useRouter();
  return () =>
    notification.info({
      message: t('started'),
      btn: (
        <Button type="primary" size="small" onClick={() => router.push('/downloads')}>
          {t('open')}
        </Button>
      ),
    });
}

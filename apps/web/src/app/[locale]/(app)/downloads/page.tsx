'use client';

import { DownloadOutlined, ReloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { App, Button, Card, Empty, Progress, Table, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/guard';
import { downloadFile } from '@/lib/academic';
import { api } from '@/lib/api';
import { isActiveJob, type JobRow } from '@/lib/jobs';

const STATUS_COLOR = { QUEUED: 'default', RUNNING: 'processing', SUCCEEDED: 'success', FAILED: 'error' } as const;

export default function DownloadsPage() {
  const t = useTranslations('jobs');
  const { message } = App.useApp();
  const { data, isFetching, refetch } = useQuery({
    queryKey: ['jobs'],
    queryFn: () => api<JobRow[]>('/jobs'),
    refetchInterval: (q) => (q.state.data?.some(isActiveJob) ? 2000 : false),
  });

  const download = async (job: JobRow) => {
    try {
      await downloadFile(`/jobs/${job.id}/download`, job.fileName ?? 'download');
    } catch (err) {
      message.error((err as Error).message);
    }
  };

  return (
    <>
      <PageHeader title={t('title')} extra={<Button icon={<ReloadOutlined />} onClick={() => refetch()} loading={isFetching} />} />
      <Card>
        <Table<JobRow>
          rowKey="id"
          dataSource={data}
          loading={!data && isFetching}
          pagination={false}
          scroll={{ x: 700 }}
          locale={{ emptyText: <Empty description={t('empty')} /> }}
          columns={[
            { title: t('name'), render: (_, j) => j.title ?? j.type },
            { title: t('created'), dataIndex: 'createdAt', width: 170, render: (v: string) => dayjs(v).format('DD MMM YYYY, HH:mm') },
            {
              title: '',
              width: 220,
              render: (_, j) =>
                isActiveJob(j) ? (
                  <Progress percent={j.progress} size="small" status="active" />
                ) : (
                  <>
                    <Tag color={STATUS_COLOR[j.status]}>{t(`status.${j.status}`)}</Tag>
                    {j.error && j.status === 'FAILED' && (
                      <Typography.Text type="danger" style={{ fontSize: 12 }}>
                        {j.error}
                      </Typography.Text>
                    )}
                  </>
                ),
            },
            {
              key: 'download',
              width: 140,
              render: (_, j) =>
                j.hasFile && (
                  <Button type="primary" size="small" icon={<DownloadOutlined />} onClick={() => download(j)}>
                    {t('download')}
                  </Button>
                ),
            },
          ]}
        />
      </Card>
    </>
  );
}

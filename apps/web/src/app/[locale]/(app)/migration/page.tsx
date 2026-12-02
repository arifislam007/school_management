'use client';

import { CheckCircleTwoTone, DownloadOutlined, InboxOutlined, LockOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Progress, Result, Select, Space, Steps, Table, Tag, Typography, Upload } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { downloadFile } from '@/lib/academic';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useJob } from '@/lib/jobs';

interface Column {
  key: string;
  label: string;
  required?: boolean;
  hint?: string;
}
interface Run {
  id: string;
  entity: string;
  status: 'UPLOADED' | 'VALIDATED' | 'COMMITTING' | 'COMMITTED' | 'FAILED';
  fileName: string;
  headers: string[];
  mapping: Record<string, string | null> | null;
  totalRows: number;
  validRows: number;
  errorRows: number;
  createdCount: number;
  updatedCount: number;
  jobId: string | null;
  hasReport: boolean;
  createdAt: string;
}
interface Entity {
  key: string;
  label: string;
  order: number;
  requires: string[];
  missing: string[];
  columns: Column[];
  ready: boolean;
  committed: boolean;
  lastRun: Run | null;
}
interface Issue {
  row: number;
  field: string;
  message: string;
}

const RUN_COLOR = { UPLOADED: 'default', VALIDATED: 'blue', COMMITTING: 'processing', COMMITTED: 'green', FAILED: 'red' } as const;

function Wizard({ entity, onClose }: { entity: Entity; onClose: () => void }) {
  const t = useTranslations('migration');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [run, setRun] = useState<Run>();
  const [sample, setSample] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [issues, setIssues] = useState<Issue[]>();
  const [jobId, setJobId] = useState<string>();
  const [error, setError] = useState<string>();
  const job = useJob(jobId);

  const step = !run ? 0 : run.status === 'UPLOADED' ? 1 : run.status === 'VALIDATED' ? 2 : 3;
  const fail = (err: unknown) => setError((err as Error).message);

  const upload = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append('file', f);
      return api<{ run: Run; sample: Record<string, string>[] }>(`/migration/entities/${entity.key}/runs`, { method: 'POST', body: fd });
    },
    onSuccess: (r) => {
      setError(undefined);
      setRun(r.run);
      setSample(r.sample);
      setMapping(r.run.mapping ?? {});
    },
    onError: fail,
  });
  const validate = useMutation({
    mutationFn: () => api<{ run: Run; issues: Issue[] }>(`/migration/runs/${run!.id}/mapping`, { method: 'PUT', body: { mapping } }),
    onSuccess: (r) => {
      setError(undefined);
      setRun(r.run);
      setIssues(r.issues);
    },
    onError: fail,
  });
  const commit = useMutation({
    mutationFn: () => api<{ job: { id: string }; run: Run }>(`/migration/runs/${run!.id}/commit`, { method: 'POST' }),
    onSuccess: (r) => {
      setError(undefined);
      setRun(r.run);
      setJobId(r.job.id);
    },
    onError: fail,
  });

  // When the import job ends, reload the run for final counts.
  useEffect(() => {
    if (!run || !job.data || (job.data.status !== 'SUCCEEDED' && job.data.status !== 'FAILED')) return;
    void api<Run>(`/migration/runs/${run.id}`).then(setRun);
    void queryClient.invalidateQueries({ queryKey: ['migration'] });
    void queryClient.invalidateQueries({ queryKey: ['academic-options'] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.data?.status]);

  const report = () =>
    downloadFile(`/migration/runs/${run!.id}/report`, `migration-${entity.key}-report.xlsx`).catch((e) => message.error((e as Error).message));

  const finished = run?.status === 'COMMITTED' || run?.status === 'FAILED';

  return (
    <Card
      title={`${t('start')}: ${entity.label}`}
      extra={<Button onClick={onClose}>{t('back')}</Button>}
    >
      <Steps
        size="small"
        current={step}
        style={{ marginBottom: 24 }}
        items={[{ title: t('upload') }, { title: t('map') }, { title: t('check') }, { title: t('importStep') }]}
      />
      {error && <Alert type="error" showIcon message={error} closable onClose={() => setError(undefined)} style={{ marginBottom: 16 }} />}

      {step === 0 && (
        <Space direction="vertical" style={{ width: '100%' }}>
          <Typography.Paragraph type="secondary">{t('uploadHelp')}</Typography.Paragraph>
          <Button icon={<DownloadOutlined />} onClick={() => downloadFile(`/migration/entities/${entity.key}/template`, `migration-${entity.key}-template.xlsx`)}>
            {t('template')}
          </Button>
          <Upload.Dragger accept=".xlsx,.csv" showUploadList={false} disabled={upload.isPending} beforeUpload={(f) => { upload.mutate(f); return false; }}>
            <p className="ant-upload-drag-icon"><InboxOutlined /></p>
            <p className="ant-upload-text">{t('upload')}</p>
          </Upload.Dragger>
        </Space>
      )}

      {step === 1 && run && (
        <Space direction="vertical" style={{ width: '100%' }} size="large">
          <Table<Column>
            size="small"
            rowKey="key"
            pagination={false}
            dataSource={entity.columns}
            columns={[
              {
                title: t('field'),
                render: (_, c) => (
                  <>
                    <Typography.Text strong>{c.label}</Typography.Text> {c.required && <Typography.Text type="danger">*</Typography.Text>}
                    {c.hint && <div style={{ fontSize: 12, color: '#888' }}>{c.hint}</div>}
                  </>
                ),
              },
              {
                title: t('fileColumn'),
                width: 300,
                render: (_, c) => (
                  <Select
                    allowClear
                    style={{ width: '100%' }}
                    status={c.required && !mapping[c.key] ? 'error' : undefined}
                    placeholder={t('notMapped')}
                    value={mapping[c.key] ?? undefined}
                    onChange={(v) => setMapping((m) => ({ ...m, [c.key]: v ?? null }))}
                    options={run.headers.map((h) => ({ value: h, label: h }))}
                  />
                ),
              },
            ]}
          />
          <div>
            <Typography.Text strong>{t('sample')}</Typography.Text>
            <Table
              size="small"
              rowKey={(_, i) => String(i)}
              pagination={false}
              scroll={{ x: 'max-content' }}
              dataSource={sample}
              columns={run.headers.map((h) => ({ title: h, dataIndex: h }))}
            />
          </div>
          <Button type="primary" loading={validate.isPending} onClick={() => validate.mutate()}>
            {t('validate')}
          </Button>
        </Space>
      )}

      {step === 2 && run && (
        <Space direction="vertical" style={{ width: '100%' }}>
          <Alert
            type={run.errorRows ? 'warning' : 'success'}
            showIcon
            message={run.errorRows ? t('summary', { valid: run.validRows, errors: run.errorRows }) : t('allGood', { valid: run.validRows })}
            description={t('rerunHint')}
          />
          {!!issues?.length && (
            <Table<Issue>
              size="small"
              rowKey={(r, i) => `${r.row}-${r.field}-${i}`}
              dataSource={issues}
              pagination={{ pageSize: 20, hideOnSinglePage: true }}
              columns={[
                { title: t('row'), dataIndex: 'row', width: 70 },
                { title: t('field'), dataIndex: 'field', width: 160 },
                { title: t('problem'), dataIndex: 'message' },
              ]}
            />
          )}
          <Space wrap>
            <Button onClick={() => setRun({ ...run, status: 'UPLOADED' })}>{t('map')}</Button>
            {run.errorRows > 0 && <Button icon={<DownloadOutlined />} onClick={report}>{t('report')}</Button>}
            <Button type="primary" disabled={!run.validRows} loading={commit.isPending} onClick={() => commit.mutate()}>
              {t('commit', { count: run.validRows })}
            </Button>
          </Space>
        </Space>
      )}

      {step === 3 && run && (
        finished ? (
          <Result
            status={run.status === 'COMMITTED' ? 'success' : 'error'}
            title={
              run.status === 'COMMITTED'
                ? t('done', { created: run.createdCount, updated: run.updatedCount, skipped: run.errorRows })
                : job.data?.error ?? run.status
            }
            extra={
              <Space>
                {run.status === 'COMMITTED' && <Button icon={<DownloadOutlined />} onClick={report}>{t('report')}</Button>}
                <Button type="primary" onClick={() => { setRun(undefined); setJobId(undefined); setIssues(undefined); }}>{t('again')}</Button>
              </Space>
            }
          />
        ) : (
          <Space direction="vertical" align="center" style={{ width: '100%', padding: 32 }}>
            <Typography.Text>{t('importing')}</Typography.Text>
            <Progress type="circle" percent={job.data?.progress ?? 0} />
          </Space>
        )
      )}
    </Card>
  );
}

function MigrationContent() {
  const t = useTranslations('migration');
  const { can } = useAuth();
  const [active, setActive] = useState<Entity>();
  const { data: entities, isLoading } = useQuery({
    queryKey: ['migration', 'entities'],
    queryFn: () => api<Entity[]>('/migration/entities'),
  });
  const { data: runs } = useQuery({ queryKey: ['migration', 'runs'], queryFn: () => api<Run[]>('/migration/runs') });
  const labelOf = (key: string) => entities?.find((e) => e.key === key)?.label ?? key;

  if (active) return <><PageHeader title={t('title')} /><Wizard entity={active} onClose={() => setActive(undefined)} /></>;

  return (
    <>
      <PageHeader title={t('title')} />
      <Typography.Paragraph type="secondary">{t('subtitle')}</Typography.Paragraph>
      <Card style={{ marginBottom: 16 }}>
        <Table<Entity>
          rowKey="key"
          loading={isLoading}
          dataSource={entities}
          pagination={false}
          scroll={{ x: 600 }}
          columns={[
            { title: t('order'), dataIndex: 'order', width: 60 },
            { title: t('entity'), dataIndex: 'label' },
            {
              title: t('status'),
              render: (_, e) =>
                e.committed ? (
                  <Space><CheckCircleTwoTone twoToneColor="#52c41a" />{t('imported')}</Space>
                ) : e.ready ? (
                  <Typography.Text type="secondary">{t('notStarted')}</Typography.Text>
                ) : (
                  <Typography.Text type="secondary"><LockOutlined /> {t('needs', { list: e.missing.map(labelOf).join(', ') })}</Typography.Text>
                ),
            },
            {
              key: 'actions',
              width: 220,
              render: (_, e) => (
                <Space>
                  <Button size="small" icon={<DownloadOutlined />} onClick={() => downloadFile(`/migration/entities/${e.key}/template`, `migration-${e.key}-template.xlsx`)}>
                    {t('template')}
                  </Button>
                  {can('migration:run') && (
                    <Button size="small" type="primary" disabled={!e.ready} onClick={() => setActive(e)}>
                      {t('start')}
                    </Button>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <Card title={t('history')}>
        <Table<Run>
          rowKey="id"
          size="small"
          dataSource={runs}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 700 }}
          columns={[
            { title: t('entity'), dataIndex: 'entity', render: (v: string) => labelOf(v) },
            { title: t('file'), dataIndex: 'fileName' },
            { title: t('rows'), render: (_, r) => `${r.totalRows} (${r.createdCount}+${r.updatedCount})` },
            { title: t('status'), dataIndex: 'status', render: (v: Run['status']) => <Tag color={RUN_COLOR[v]}>{t(`runStatus.${v}`)}</Tag> },
            { title: '', dataIndex: 'createdAt', render: (v: string) => dayjs(v).format('DD MMM YYYY, HH:mm') },
            {
              key: 'report',
              render: (_, r) =>
                r.hasReport && (
                  <Button size="small" icon={<DownloadOutlined />} onClick={() => downloadFile(`/migration/runs/${r.id}/report`, `migration-${r.entity}-report.xlsx`)}>
                    {t('report')}
                  </Button>
                ),
            },
          ]}
        />
      </Card>
    </>
  );
}

export default function MigrationPage() {
  return (
    <RequirePermission permission="migration:view">
      <MigrationContent />
    </RequirePermission>
  );
}

'use client';

import { DownloadOutlined, InboxOutlined } from '@ant-design/icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Form, Radio, Result, Row, Space, Steps, Table, Tag, Typography, Upload } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { Link } from '@/i18n/routing';
import { currentYearId, downloadFile, PlacementFields, useAcademicOptions, type PlacementValue } from '@/lib/academic';
import { api } from '@/lib/api';

interface PreviewRow {
  rowNumber: number;
  data: Record<string, string | number | undefined>;
  errors: Record<string, string[]>;
}
interface Preview {
  total: number;
  validCount: number;
  errorCount: number;
  rows: PreviewRow[];
}

function ImportContent() {
  const t = useTranslations();
  const ts = useTranslations('students');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const [placement, setPlacement] = useState<PlacementValue>({});
  const [idMode, setIdMode] = useState<'AUTO' | 'CUSTOM'>('AUTO');
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<Preview>();
  const [done, setDone] = useState<number>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (opts && !placement.academicYearId) setPlacement((p) => ({ ...p, academicYearId: currentYearId(opts) }));
  }, [opts, placement.academicYearId]);

  const ready = Boolean(placement.academicYearId && placement.sectionId);
  const step = done !== undefined ? 3 : preview ? 2 : ready ? 1 : 0;

  const formData = (f: File) => {
    const fd = new FormData();
    fd.append('file', f);
    fd.append('academicYearId', placement.academicYearId ?? '');
    fd.append('sectionId', placement.sectionId ?? '');
    if (placement.groupId) fd.append('groupId', placement.groupId);
    if (placement.categoryId) fd.append('categoryId', placement.categoryId);
    fd.append('idMode', idMode);
    return fd;
  };

  const check = useMutation({
    mutationFn: (f: File) => api<Preview>('/students/import/preview', { method: 'POST', body: formData(f) }),
    onSuccess: (p) => {
      setError(undefined);
      setPreview(p);
    },
    onError: (err) => setError((err as Error).message),
  });

  const commit = useMutation({
    mutationFn: () => api<{ count: number }>('/students/import', { method: 'POST', body: formData(file!) }),
    onSuccess: (res) => {
      message.success(ts('importDone', { count: res.count }));
      void queryClient.invalidateQueries({ queryKey: ['students'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setDone(res.count);
    },
    onError: (err) => setError((err as Error).message),
  });

  const reset = () => {
    setFile(undefined);
    setPreview(undefined);
    setDone(undefined);
    setError(undefined);
  };

  const fieldLabel = (key: string) => (key === 'studentCode' ? ts('studentId') : ts(key as 'name'));

  return (
    <>
      <PageHeader title={ts('importTitle')} />
      <Card style={{ marginBottom: 16 }}>
        <Steps
          current={step}
          size="small"
          style={{ marginBottom: 24 }}
          items={[{ title: ts('step1') }, { title: ts('step2') }, { title: ts('step3') }, { title: t('common.saved') }]}
        />
        <Form layout="vertical" disabled={Boolean(preview)}>
          <Row gutter={16}>
            <PlacementFields value={placement} onChange={(p) => { setPlacement(p); reset(); }} span={4} />
          </Row>
          <Form.Item label={ts('idMode')} help={idMode === 'AUTO' ? ts('idAutoHelp') : undefined}>
            <Radio.Group value={idMode} onChange={(e) => setIdMode(e.target.value)} optionType="button" buttonStyle="solid">
              <Radio value="AUTO">{ts('idAuto')}</Radio>
              <Radio value="CUSTOM">{ts('idCustom')}</Radio>
            </Radio.Group>
          </Form.Item>
        </Form>
        <Button icon={<DownloadOutlined />} onClick={() => downloadFile('/students/import/template', 'student-registration-template.xlsx')}>
          {ts('downloadTemplate')}
        </Button>
      </Card>

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} closable onClose={() => setError(undefined)} />}

      {done !== undefined ? (
        <Card>
          <Result
            status="success"
            title={ts('importDone', { count: done })}
            extra={
              <Space>
                <Button type="primary" onClick={reset}>
                  {ts('startOver')}
                </Button>
                <Link href="/students">
                  <Button>{t('menu.student_list')}</Button>
                </Link>
              </Space>
            }
          />
        </Card>
      ) : !preview ? (
        <Card>
          <Upload.Dragger
            accept=".xlsx"
            maxCount={1}
            disabled={!ready || check.isPending}
            showUploadList={false}
            beforeUpload={(f) => {
              setFile(f);
              check.mutate(f);
              return false;
            }}
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p className="ant-upload-text">{ts('uploadFile')}</p>
            <p className="ant-upload-hint">{ready ? ts('uploadHelp') : ts('step1')}</p>
          </Upload.Dragger>
        </Card>
      ) : (
        <Card>
          <Space direction="vertical" style={{ width: '100%' }}>
            <Alert
              type={preview.errorCount ? 'warning' : 'success'}
              showIcon
              message={ts('previewSummary', { valid: preview.validCount, total: preview.total, errors: preview.errorCount })}
              description={preview.errorCount ? ts('fixErrors') : undefined}
            />
            <Space>
              <Button onClick={reset}>{ts('back')}</Button>
              <Button type="primary" disabled={preview.errorCount > 0} loading={commit.isPending} onClick={() => commit.mutate()}>
                {ts('confirmImport', { count: preview.total })}
              </Button>
            </Space>
            <Table<PreviewRow>
              size="small"
              rowKey="rowNumber"
              dataSource={preview.rows}
              pagination={{ pageSize: 50, hideOnSinglePage: true }}
              scroll={{ x: 1100 }}
              rowClassName={(r) => (Object.keys(r.errors).length ? 'import-row-error' : '')}
              columns={[
                { title: ts('rowNo'), dataIndex: 'rowNumber', width: 60 },
                ...(idMode === 'CUSTOM' ? [{ title: ts('studentId'), dataIndex: ['data', 'studentCode'] }] : []),
                { title: ts('name'), dataIndex: ['data', 'name'] },
                { title: ts('roll'), dataIndex: ['data', 'roll'], width: 70 },
                { title: ts('registrationNo'), dataIndex: ['data', 'registrationNo'] },
                { title: ts('mobile'), dataIndex: ['data', 'mobile'] },
                { title: ts('gender'), dataIndex: ['data', 'gender'], width: 90 },
                { title: ts('religion'), dataIndex: ['data', 'religion'], width: 110 },
                {
                  title: ts('errors'),
                  render: (_, r) =>
                    Object.keys(r.errors).length ? (
                      <Space direction="vertical" size={0}>
                        {Object.entries(r.errors).map(([k, msgs]) => (
                          <Typography.Text key={k} type="danger" style={{ fontSize: 12 }}>
                            {fieldLabel(k)}: {msgs.join('; ')}
                          </Typography.Text>
                        ))}
                      </Space>
                    ) : (
                      <Tag color="green">OK</Tag>
                    ),
                },
              ]}
            />
          </Space>
        </Card>
      )}
    </>
  );
}

export default function ImportPage() {
  return (
    <RequirePermission permission="students:create">
      <ImportContent />
    </RequirePermission>
  );
}

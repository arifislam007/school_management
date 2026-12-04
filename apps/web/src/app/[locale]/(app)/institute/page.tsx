'use client';

import { UploadOutlined } from '@ant-design/icons';
import { zodResolver } from '@hookform/resolvers/zod';
import { instituteSchema, type InstituteInput } from '@school/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, Form, Input, Row, Skeleton, Space, Typography, Upload } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api, apiUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { applyServerErrors, Field } from '@/lib/form';
import type { Institute } from '@/lib/types';
import { SignatureBox } from '@/components/signature-box';

const FIELDS: { name: keyof InstituteInput; span?: number }[] = [
  { name: 'name' },
  { name: 'nameBn' },
  { name: 'eiin' },
  { name: 'instituteCode' },
  { name: 'phone' },
  { name: 'email' },
  { name: 'website' },
  { name: 'headTeacherName' },
  { name: 'address', span: 24 },
];

function InstituteContent() {
  const t = useTranslations();
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const [logoVersion, setLogoVersion] = useState(0);
  const editable = can('institute:update');

  const { data, isLoading } = useQuery({ queryKey: ['institute'], queryFn: () => api<Institute>('/institute') });
  const form = useForm<InstituteInput>({ resolver: zodResolver(instituteSchema) });

  useEffect(() => {
    if (!data) return;
    form.reset(
      Object.fromEntries(FIELDS.map(({ name }) => [name, (data[name as keyof Institute] as string | null) ?? ''])) as InstituteInput,
    );
  }, [data, form]);

  const save = useMutation({
    mutationFn: (values: InstituteInput) => api<Institute>('/institute', { method: 'PUT', body: values }),
    onSuccess: () => {
      message.success(t('common.saved'));
      void queryClient.invalidateQueries({ queryKey: ['institute'] });
    },
    onError: (err) => setError(applyServerErrors(err, form.setError)),
  });

  const uploadLogo = async (file: File) => {
    const body = new FormData();
    body.append('file', file);
    try {
      await api('/institute/logo', { method: 'POST', body });
      message.success(t('common.saved'));
      setLogoVersion((v) => v + 1);
      void queryClient.invalidateQueries({ queryKey: ['institute'] });
    } catch (err) {
      message.error((err as Error).message);
    }
    return false;
  };

  if (isLoading) return <Skeleton active />;

  return (
    <>
      <PageHeader title={t('institute.title')} />
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={16}>
          <Card>
            {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
            <Form layout="vertical" disabled={!editable} onFinish={form.handleSubmit((v) => {
              setError(undefined);
              save.mutate(v);
            })}>
              <Row gutter={16}>
                {FIELDS.map(({ name, span }) => (
                  <Col key={name} xs={24} md={span ?? 12}>
                    <Field
                      control={form.control}
                      name={name}
                      label={t(`institute.${name}`)}
                      required={name === 'name'}
                      render={(f) =>
                        name === 'address' ? <Input.TextArea {...f} rows={2} /> : <Input {...f} value={f.value ?? ''} />
                      }
                    />
                  </Col>
                ))}
              </Row>
              {editable && (
                <Button type="primary" htmlType="submit" loading={save.isPending}>
                  {t('common.save')}
                </Button>
              )}
            </Form>
          </Card>
        </Col>
        <Col xs={24} lg={8}>
          <Card title={t('institute.logo')}>
            <Space direction="vertical" align="center" style={{ width: '100%' }}>
              {data?.logoKey ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`${apiUrl('/institute/public/logo')}?v=${logoVersion}-${data.logoKey}`}
                  alt=""
                  style={{ maxHeight: 140, maxWidth: '100%' }}
                />
              ) : (
                <Typography.Text type="secondary">—</Typography.Text>
              )}
              {editable && (
                <Upload accept="image/png,image/jpeg,image/webp" showUploadList={false} beforeUpload={uploadLogo}>
                  <Button icon={<UploadOutlined />}>{t('institute.uploadLogo')}</Button>
                </Upload>
              )}
              <Typography.Text type="secondary">{t('institute.logoHelp')}</Typography.Text>
            </Space>
          </Card>
          <Card title={t('signature.headTitle')} style={{ marginTop: 16 }}>
            <SignatureBox path="/institute/head-signature" editable={editable} />
          </Card>
        </Col>
      </Row>
    </>
  );
}

export default function InstitutePage() {
  return (
    <RequirePermission permission="institute:view">
      <InstituteContent />
    </RequirePermission>
  );
}

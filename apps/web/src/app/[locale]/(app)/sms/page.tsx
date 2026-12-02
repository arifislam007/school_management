'use client';

import { InboxOutlined, SendOutlined } from '@ant-design/icons';
import { SMS_PLACEHOLDERS, smsLength } from '@school/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, Descriptions, Form, Input, Modal, Row, Select, Space, Statistic, Switch, Table, Tabs, Tag, Typography, Upload } from 'antd';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { useAcademicOptions, useLocalName } from '@/lib/academic';
import { api } from '@/lib/api';

interface Preview {
  recipients: number;
  skipped: number;
  segments: number;
  cost: number;
  available: number;
  enough: boolean;
  unresolved: string[];
  sample: { name?: string; mobile: string; text: string; segments: number }[];
  columns?: string[];
}
type Audience = 'STUDENTS' | 'STAFF' | 'EXCEL' | 'NUMBERS';

function SendContent() {
  const t = useTranslations('sms');
  const tc = useTranslations('common');
  const name = useLocalName();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const { data: templates } = useQuery({ queryKey: ['sms', 'templates'], queryFn: () => api<{ id: string; name: string; body: string }[]>('/sms/templates') });
  const { data: balance } = useQuery({ queryKey: ['sms', 'balance'], queryFn: () => api<{ availableGeneral: number; availableMasking: number }>('/sms/balance') });

  const [audience, setAudience] = useState<Audience>('STUDENTS');
  const [body, setBody] = useState('');
  const [title, setTitle] = useState('');
  const [masking, setMasking] = useState(false);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [sectionIds, setSectionIds] = useState<string[]>([]);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [userTypes, setUserTypes] = useState<string[]>([]);
  const [numbers, setNumbers] = useState('');
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState<string>();

  const len = smsLength(body);
  const payload = () => ({
    audience,
    body,
    title: title || undefined,
    masking,
    classIds,
    sectionIds,
    groupIds,
    userTypes,
    numbers: numbers.split(/[\s,;]+/).filter(Boolean),
  });
  const excelForm = () => {
    const fd = new FormData();
    fd.append('file', file!);
    fd.append('body', body);
    fd.append('masking', String(masking));
    if (title) fd.append('title', title);
    return fd;
  };

  const check = useMutation({
    mutationFn: () =>
      audience === 'EXCEL'
        ? api<Preview>('/sms/excel', { method: 'POST', body: excelForm() })
        : api<Preview>('/sms/preview', { method: 'POST', body: payload() }),
    onSuccess: (p) => {
      setError(undefined);
      setPreview(p);
    },
    onError: (e) => setError((e as Error).message),
  });
  const send = useMutation({
    mutationFn: () =>
      audience === 'EXCEL'
        ? api<{ queued: number }>('/sms/excel', { method: 'POST', body: excelForm(), query: { send: 'true' } })
        : api<{ queued: number }>('/sms/send', { method: 'POST', body: payload() }),
    onSuccess: (r) => {
      message.success(t('queued', { count: r.queued }));
      setPreview(undefined);
      void queryClient.invalidateQueries({ queryKey: ['sms'] });
    },
    onError: (e) => setError((e as Error).message),
  });

  const sections = opts?.sections.filter((s) => !classIds.length || classIds.includes(s.classId));
  const canCheck = body.trim() && (audience !== 'EXCEL' || file) && (audience !== 'NUMBERS' || numbers.trim());

  return (
    <>
      <PageHeader
        title={t('send')}
        extra={
          <Space>
            <Statistic title={t('general')} value={balance?.availableGeneral ?? 0} valueStyle={{ fontSize: 18 }} />
            <Statistic title={t('maskingType')} value={balance?.availableMasking ?? 0} valueStyle={{ fontSize: 18 }} />
          </Space>
        }
      />
      <Row gutter={16}>
        <Col xs={24} lg={14}>
          <Card style={{ marginBottom: 16 }}>
            <Tabs
              activeKey={audience}
              onChange={(k) => { setAudience(k as Audience); setPreview(undefined); }}
              items={[
                {
                  key: 'STUDENTS',
                  label: t('students'),
                  children: (
                    <Form layout="vertical">
                      <Form.Item label={t('classes')}>
                        <Select mode="multiple" allowClear value={classIds} onChange={setClassIds} options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} />
                      </Form.Item>
                      <Form.Item label={t('sections')}>
                        <Select mode="multiple" allowClear value={sectionIds} onChange={setSectionIds} options={sections?.map((s) => ({ value: s.id, label: s.label }))} />
                      </Form.Item>
                      <Form.Item label={t('groups')} help={t('allStudents')}>
                        <Select mode="multiple" allowClear value={groupIds} onChange={setGroupIds} options={opts?.groups.map((g) => ({ value: g.id, label: name(g) }))} />
                      </Form.Item>
                    </Form>
                  ),
                },
                {
                  key: 'STAFF',
                  label: t('staff'),
                  children: (
                    <Form layout="vertical">
                      <Form.Item label={t('userTypes')}>
                        <Select mode="multiple" allowClear value={userTypes} onChange={setUserTypes} options={['ADMIN', 'TEACHER', 'STAFF'].map((v) => ({ value: v, label: v }))} />
                      </Form.Item>
                    </Form>
                  ),
                },
                {
                  key: 'EXCEL',
                  label: t('excel'),
                  children: (
                    <Space direction="vertical" style={{ width: '100%' }}>
                      <Typography.Text type="secondary">{t('excelHelp')}</Typography.Text>
                      <Upload.Dragger accept=".xlsx,.csv" maxCount={1} beforeUpload={(f) => { setFile(f); setPreview(undefined); return false; }} onRemove={() => setFile(undefined)}>
                        <p className="ant-upload-drag-icon"><InboxOutlined /></p>
                        <p className="ant-upload-text">{file?.name ?? t('excel')}</p>
                      </Upload.Dragger>
                    </Space>
                  ),
                },
                {
                  key: 'NUMBERS',
                  label: t('numbers'),
                  children: (
                    <Form layout="vertical">
                      <Form.Item help={t('numbersHelp')}>
                        <Input.TextArea rows={5} value={numbers} onChange={(e) => setNumbers(e.target.value)} placeholder="01712345678" />
                      </Form.Item>
                    </Form>
                  ),
                },
              ]}
            />
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card>
            <Form layout="vertical">
              <Form.Item label={t('template')}>
                <Select allowClear placeholder={t('template')} onChange={(id) => setBody(templates?.find((x) => x.id === id)?.body ?? body)} options={templates?.map((x) => ({ value: x.id, label: x.name }))} />
              </Form.Item>
              <Form.Item
                label={t('message')}
                help={
                  <Space direction="vertical" size={0}>
                    <span>{t('length', { chars: len.length, segments: len.segments, encoding: len.unicode ? 'Unicode' : 'GSM' })}</span>
                    <span>{t('placeholders')}: {SMS_PLACEHOLDERS.map((p) => `{${p}}`).join(' ')}{preview?.columns ? ` ${preview.columns.map((c) => `{${c}}`).join(' ')}` : ''}</span>
                  </Space>
                }
              >
                <Input.TextArea rows={6} maxLength={1000} value={body} onChange={(e) => { setBody(e.target.value); setPreview(undefined); }} />
              </Form.Item>
              <Form.Item label={t('title')}>
                <Input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
              </Form.Item>
              <Form.Item label={t('masking')}>
                <Switch checked={masking} onChange={(v) => { setMasking(v); setPreview(undefined); }} />
              </Form.Item>
              {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
              <Button type="primary" icon={<SendOutlined />} disabled={!canCheck} loading={check.isPending} onClick={() => check.mutate()}>
                {t('preview')}
              </Button>
            </Form>
          </Card>
        </Col>
      </Row>

      <Modal
        open={Boolean(preview)}
        width={720}
        title={t('preview')}
        onCancel={() => setPreview(undefined)}
        okText={t('sendNow', { count: preview?.recipients ?? 0 })}
        okButtonProps={{ disabled: !preview?.enough || !preview?.recipients || preview.unresolved.length > 0, loading: send.isPending }}
        cancelText={tc('cancel')}
        onOk={() => send.mutate()}
      >
        {preview && (
          <Space direction="vertical" style={{ width: '100%' }}>
            {!preview.enough && <Alert type="error" showIcon message={t('notEnough')} />}
            {preview.unresolved.length > 0 && <Alert type="warning" showIcon message={t('unknown', { list: preview.unresolved.map((u) => `{${u}}`).join(', ') })} />}
            <Descriptions size="small" column={2} bordered>
              <Descriptions.Item label={t('recipients')}>{preview.recipients}</Descriptions.Item>
              <Descriptions.Item label={t('skipped')}>{preview.skipped}</Descriptions.Item>
              <Descriptions.Item label={t('segments')}>{preview.segments}</Descriptions.Item>
              <Descriptions.Item label={t('available')}>{preview.available}</Descriptions.Item>
              <Descriptions.Item label={t('cost')}>{preview.cost}</Descriptions.Item>
            </Descriptions>
            <Table
              size="small"
              rowKey={(r) => r.mobile + r.text}
              pagination={false}
              dataSource={preview.sample}
              columns={[
                { title: t('mobile'), dataIndex: 'mobile', width: 120 },
                { title: t('message'), dataIndex: 'text' },
                { title: '#', dataIndex: 'segments', width: 50, render: (v) => <Tag>{v}</Tag> },
              ]}
            />
          </Space>
        )}
      </Modal>
    </>
  );
}

export default function SmsSendPage() {
  return (
    <RequirePermission permission="sms:send">
      <SendContent />
    </RequirePermission>
  );
}

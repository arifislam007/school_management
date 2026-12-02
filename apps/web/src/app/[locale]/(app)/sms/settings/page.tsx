'use client';

import { CheckOutlined, CloseOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { SMS_EVENT_KEYS, SMS_PROVIDERS, smsLength } from '@school/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, Descriptions, Form, Input, InputNumber, Modal, Popconfirm, Row, Select, Space, Switch, Table, Tabs, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/* eslint-disable @typescript-eslint/no-explicit-any */
const CREDENTIAL_FIELDS: Record<string, string[]> = { MOCK: [], SSL_WIRELESS: ['apiToken', 'sid'], BULKSMSBD: ['apiKey'] };

function GatewayTab() {
  const t = useTranslations('sms');
  const tc = useTranslations('common');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const { data } = useQuery({ queryKey: ['sms', 'gateway'], queryFn: () => api<any>('/sms/gateway') });
  const provider = Form.useWatch('provider', form) ?? data?.provider;
  useEffect(() => {
    if (data) form.setFieldsValue({ ...data, credentials: {} });
  }, [data, form]);
  const save = useMutation({
    mutationFn: (v: any) => {
      const credentials = Object.fromEntries(Object.entries(v.credentials ?? {}).filter(([, val]) => val));
      return api('/sms/gateway', { method: 'PUT', body: { ...v, credentials } });
    },
    onSuccess: () => {
      message.success(tc('saved'));
      void queryClient.invalidateQueries({ queryKey: ['sms'] });
    },
    onError: (e) => message.error((e as Error).message),
  });
  return (
    <Form form={form} layout="vertical" style={{ maxWidth: 640 }} onFinish={(v) => save.mutate(v)}>
      {provider === 'MOCK' && <Alert type="info" showIcon message={t('providers.MOCK')} style={{ marginBottom: 16 }} />}
      <Row gutter={16}>
        <Col span={12}><Form.Item name="provider" label={t('provider')}><Select options={SMS_PROVIDERS.map((p) => ({ value: p, label: t(`providers.${p}`) }))} /></Form.Item></Col>
        <Col span={12}><Form.Item name="isActive" label={t('enabled')} valuePropName="checked"><Switch /></Form.Item></Col>
        <Col span={12}><Form.Item name="senderId" label={t('senderId')}><Input /></Form.Item></Col>
        <Col span={12}><Form.Item name="maskingSenderId" label={t('maskingSenderId')}><Input /></Form.Item></Col>
        <Col span={12}><Form.Item name="costGeneral" label={t('costGeneral')}><InputNumber min={0} step={0.01} style={{ width: '100%' }} /></Form.Item></Col>
        <Col span={12}><Form.Item name="costMasking" label={t('costMasking')}><InputNumber min={0} step={0.01} style={{ width: '100%' }} /></Form.Item></Col>
      </Row>
      {(CREDENTIAL_FIELDS[provider] ?? []).length > 0 && (
        <>
          <Typography.Title level={5}>{t('credentials')}</Typography.Title>
          <Typography.Paragraph type="secondary">{t('credentialsHelp')}</Typography.Paragraph>
          {CREDENTIAL_FIELDS[provider].map((k) => (
            <Form.Item key={k} name={['credentials', k]} label={`${t(k as 'apiKey')} ${data?.credentials?.[k] ? `(${data.credentials[k]})` : ''}`}>
              <Input.Password autoComplete="off" />
            </Form.Item>
          ))}
        </>
      )}
      <Button type="primary" htmlType="submit" loading={save.isPending}>{tc('save')}</Button>
    </Form>
  );
}

function TemplatesTab() {
  const t = useTranslations('sms');
  const tc = useTranslations('common');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const [edit, setEdit] = useState<any | null>(null);
  const [error, setError] = useState<string>();
  const body = Form.useWatch('body', form) ?? '';
  const { data } = useQuery({ queryKey: ['sms', 'templates'], queryFn: () => api<any[]>('/sms/templates') });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['sms', 'templates'] });
  const remove = useMutation({ mutationFn: (id: string) => api(`/sms/templates/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const len = smsLength(body);
  return (
    <>
      <Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 16 }} onClick={() => { setError(undefined); setEdit({ category: 'GENERAL' }); }}>{tc('add')}</Button>
      <Table rowKey="id" size="small" dataSource={data} pagination={false} columns={[
        { title: t('name'), dataIndex: 'name', width: 200 },
        { title: t('category'), dataIndex: 'category', width: 120 },
        { title: t('message'), dataIndex: 'body' },
        { key: 'a', width: 100, render: (_, r) => (
          <Space>
            <Button size="small" icon={<EditOutlined />} onClick={() => { setError(undefined); setEdit(r); }} />
            <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}><Button size="small" danger icon={<DeleteOutlined />} /></Popconfirm>
          </Space>
        ) },
      ]} />
      <Modal
        open={Boolean(edit)}
        title={t('templates')}
        onCancel={() => setEdit(null)}
        okText={tc('save')}
        destroyOnClose
        afterOpenChange={(o) => { if (o) { form.resetFields(); form.setFieldsValue(edit); } }}
        onOk={async () => {
          const v = form.getFieldsValue(true);
          try {
            await (edit?.id ? api(`/sms/templates/${edit.id}`, { method: 'PATCH', body: v }) : api('/sms/templates', { method: 'POST', body: v }));
            message.success(tc('saved'));
            setEdit(null);
            refresh();
          } catch (e) {
            if (e instanceof ApiError && e.errors) form.setFields(Object.entries(e.errors).map(([n, errors]) => ({ name: n, errors })));
            setError((e as Error).message);
          }
        }}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="name" label={t('name')} required><Input /></Form.Item>
          <Form.Item name="category" label={t('category')}><Input /></Form.Item>
          <Form.Item name="body" label={t('message')} required help={t('length', { chars: len.length, segments: len.segments, encoding: len.unicode ? 'Unicode' : 'GSM' })}>
            <Input.TextArea rows={4} maxLength={1000} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}

function EventsTab() {
  const t = useTranslations('sms');
  const tc = useTranslations('common');
  const { message } = App.useApp();
  const { data, refetch } = useQuery({ queryKey: ['sms', 'events'], queryFn: () => api<Record<string, { enabled: boolean; body: string }>>('/sms/events') });
  const [state, setState] = useState<Record<string, { enabled: boolean; body: string }>>({});
  useEffect(() => {
    if (data) setState(data);
  }, [data]);
  const save = useMutation({
    mutationFn: () => api('/sms/events', { method: 'PUT', body: state }),
    onSuccess: () => {
      message.success(tc('saved'));
      void refetch();
    },
    onError: (e) => message.error((e as Error).message),
  });
  return (
    <Space direction="vertical" style={{ width: '100%', maxWidth: 760 }}>
      {SMS_EVENT_KEYS.map((k) => (
        <Card key={k} size="small" title={t(`eventNames.${k}`)} extra={<Switch checked={state[k]?.enabled} onChange={(enabled) => setState((s) => ({ ...s, [k]: { ...s[k], enabled } }))} />}>
          <Input.TextArea rows={2} maxLength={1000} value={state[k]?.body} onChange={(e) => setState((s) => ({ ...s, [k]: { ...s[k], body: e.target.value } }))} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {(() => {
              const l = smsLength(state[k]?.body ?? '');
              return t('length', { chars: l.length, segments: l.segments, encoding: l.unicode ? 'Unicode' : 'GSM' });
            })()}
          </Typography.Text>
        </Card>
      ))}
      <Button type="primary" loading={save.isPending} onClick={() => save.mutate()}>{tc('save')}</Button>
    </Space>
  );
}

function PurchasesTab() {
  const t = useTranslations('sms');
  const tc = useTranslations('common');
  const { user } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const [open, setOpen] = useState(false);
  const { data: balance } = useQuery({ queryKey: ['sms', 'balance'], queryFn: () => api<any>('/sms/balance') });
  const { data: requests } = useQuery({ queryKey: ['sms', 'purchases'], queryFn: () => api<any[]>('/sms/purchases') });
  const { data: ledger } = useQuery({ queryKey: ['sms', 'ledger'], queryFn: () => api<any[]>('/sms/ledger') });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['sms'] });
  const decide = useMutation({
    mutationFn: ({ id, ok }: { id: string; ok: boolean }) => api(`/sms/purchases/${id}/${ok ? 'approve' : 'reject'}`, { method: 'POST' }),
    onSuccess: refresh,
    onError: (e) => message.error((e as Error).message),
  });
  return (
    <Space direction="vertical" style={{ width: '100%' }} size="large">
      <Descriptions bordered size="small" column={{ xs: 1, md: 3 }}>
        <Descriptions.Item label={t('general')}>{balance?.general ?? 0}</Descriptions.Item>
        <Descriptions.Item label={t('maskingType')}>{balance?.masking ?? 0}</Descriptions.Item>
        <Descriptions.Item label={t('providerBalance')}>{balance?.provider?.general ?? '—'}</Descriptions.Item>
      </Descriptions>
      <div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)} style={{ marginBottom: 12 }}>{t('requestPurchase')}</Button>
        <Table rowKey="id" size="small" dataSource={requests} pagination={false} columns={[
          { title: '', dataIndex: 'createdAt', width: 140, render: (v) => dayjs(v).format('DD MMM YYYY') },
          { title: t('type'), dataIndex: 'type' },
          { title: t('quantity'), dataIndex: 'quantity' },
          { title: t('amount'), dataIndex: 'amount' },
          { title: t('note'), dataIndex: 'note' },
          { title: t('status'), dataIndex: 'status', render: (v) => <Tag color={v === 'APPROVED' ? 'green' : v === 'REJECTED' ? 'red' : 'gold'}>{t(`purchaseStatus.${v}` as 'purchaseStatus.PENDING')}</Tag> },
          { key: 'a', width: 110, render: (_, r) => r.status === 'PENDING' && user?.isSuperAdmin && (
            <Space>
              <Button size="small" type="primary" icon={<CheckOutlined />} onClick={() => decide.mutate({ id: r.id, ok: true })}>{t('approve')}</Button>
              <Button size="small" danger icon={<CloseOutlined />} onClick={() => decide.mutate({ id: r.id, ok: false })} />
            </Space>
          ) },
        ]} />
      </div>
      <div>
        <Typography.Title level={5}>{t('ledger')}</Typography.Title>
        <Table rowKey="id" size="small" dataSource={ledger} pagination={{ pageSize: 20, hideOnSinglePage: true }} columns={[
          { title: '', dataIndex: 'createdAt', width: 150, render: (v) => dayjs(v).format('DD MMM, HH:mm') },
          { title: t('type'), dataIndex: 'type', width: 100 },
          { title: t('change'), dataIndex: 'delta', width: 100, render: (v) => <Typography.Text type={v < 0 ? 'danger' : 'success'}>{v > 0 ? `+${v}` : v}</Typography.Text> },
          { title: t('reason'), dataIndex: 'reason' },
        ]} />
      </div>
      <Modal
        open={open}
        title={t('requestPurchase')}
        onCancel={() => setOpen(false)}
        okText={tc('save')}
        destroyOnClose
        onOk={async () => {
          try {
            await api('/sms/purchases', { method: 'POST', body: form.getFieldsValue(true) });
            setOpen(false);
            refresh();
          } catch (e) {
            message.error((e as Error).message);
          }
        }}
      >
        <Form form={form} layout="vertical" preserve={false} initialValues={{ type: 'GENERAL' }}>
          <Form.Item name="type" label={t('type')}><Select options={[{ value: 'GENERAL', label: t('general') }, { value: 'MASKING', label: t('maskingType') }]} /></Form.Item>
          <Form.Item name="quantity" label={t('quantity')} required><InputNumber min={1} style={{ width: '100%' }} /></Form.Item>
          <Form.Item name="amount" label={t('amount')}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>
          <Form.Item name="note" label={t('note')}><Input.TextArea rows={2} maxLength={300} /></Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}

export default function SmsSettingsPage() {
  const t = useTranslations('sms');
  return (
    <RequirePermission permission="sms:manage">
      <PageHeader title={t('settings')} />
      <Card>
        <Tabs
          destroyInactiveTabPane
          items={[
            { key: 'purchases', label: t('purchases'), children: <PurchasesTab /> },
            { key: 'events', label: t('events'), children: <EventsTab /> },
            { key: 'templates', label: t('templates'), children: <TemplatesTab /> },
            { key: 'gateway', label: t('gateway'), children: <GatewayTab /> },
          ]}
        />
      </Card>
    </RequirePermission>
  );
}

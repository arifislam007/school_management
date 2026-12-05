'use client';

import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { LEDGER_TYPES, ledgerSchema } from '@school/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Checkbox, Col, Form, Input, InputNumber, Modal, Popconfirm, Row, Select, Space, Switch, Table, Tag } from 'antd';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { drCr, useLedgers, type Ledger } from '@/lib/fees';

const TYPE_COLORS: Record<string, string> = { ASSET: 'blue', LIABILITY: 'orange', EQUITY: 'purple', INCOME: 'green', EXPENSE: 'volcano' };

function LedgersContent() {
  const t = useTranslations('accounts');
  const tc = useTranslations('common');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [showInactive, setShowInactive] = useState(false);
  const [type, setType] = useState<string>();
  const { data, isFetching } = useLedgers(showInactive);
  const [edit, setEdit] = useState<Partial<Ledger> | null>(null);
  const [form] = Form.useForm();
  const [error, setError] = useState<string>();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['ledgers'] });
    void queryClient.invalidateQueries({ queryKey: ['fee-options'] });
  };
  const remove = useMutation({
    mutationFn: (id: string) => api(`/accounts/ledgers/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      message.success(tc('deleted'));
      refresh();
    },
    onError: (e) => message.error((e as Error).message),
  });
  const submit = async () => {
    const body = form.getFieldsValue(true);
    const parsed = ledgerSchema.safeParse(body);
    if (!parsed.success) {
      form.setFields(parsed.error.issues.map((i) => ({ name: String(i.path[0]), errors: [i.message] })));
      return;
    }
    try {
      await (edit?.id ? api(`/accounts/ledgers/${edit.id}`, { method: 'PATCH', body }) : api('/accounts/ledgers', { method: 'POST', body }));
      message.success(tc('saved'));
      setEdit(null);
      refresh();
    } catch (e) {
      if (e instanceof ApiError && e.errors) form.setFields(Object.entries(e.errors).map(([n, errors]) => ({ name: n, errors })));
      setError((e as Error).message);
    }
  };

  return (
    <>
      <PageHeader title={t('ledgersTitle')} extra={can('accounts:setup') && <Button type="primary" icon={<PlusOutlined />} onClick={() => { setError(undefined); setEdit({}); }}>{t('addLedger')}</Button>} />
      <Card>
        <Space wrap style={{ marginBottom: 16 }}>
          <Select allowClear placeholder={t('type')} style={{ width: 180 }} value={type} onChange={setType} options={LEDGER_TYPES.map((v) => ({ value: v, label: t(`ledgerTypes.${v}`) }))} />
          <Checkbox checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)}>{tc('inactive')}</Checkbox>
        </Space>
        <Table<Ledger>
          rowKey="id"
          size="small"
          loading={isFetching}
          dataSource={data?.filter((l) => !type || l.type === type)}
          pagination={false}
          scroll={{ x: 800 }}
          rowClassName={(r) => (r.isActive ? '' : 'row-muted')}
          columns={[
            { title: t('code'), dataIndex: 'code', width: 90 },
            { title: t('name'), dataIndex: 'name', render: (v, r) => <>{v}{r.isCashBank && <Tag color="cyan" style={{ marginLeft: 6 }}>{t('isCashBank')}</Tag>}{r.isSystem && <Tag style={{ marginLeft: 6 }}>{t('builtIn')}</Tag>}</> },
            { title: t('nameBn'), dataIndex: 'nameBn' },
            { title: t('type'), dataIndex: 'type', width: 130, render: (v) => <Tag color={TYPE_COLORS[v]}>{t(`ledgerTypes.${v}`)}</Tag> },
            { title: t('openingBalance'), dataIndex: 'openingBalance', width: 150, align: 'right', render: (v) => (v ? drCr(v) : '') },
            {
              key: 'a',
              width: 90,
              render: (_, r) =>
                can('accounts:setup') && (
                  <Space>
                    <Button size="small" icon={<EditOutlined />} onClick={() => { setError(undefined); setEdit(r); }} />
                    {!r.isSystem && (
                      <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}>
                        <Button size="small" danger icon={<DeleteOutlined />} />
                      </Popconfirm>
                    )}
                  </Space>
                ),
            },
          ]}
        />
      </Card>
      <Modal
        open={Boolean(edit)}
        title={edit?.id ? tc('edit') : t('addLedger')}
        onCancel={() => setEdit(null)}
        onOk={submit}
        okText={tc('save')}
        cancelText={tc('cancel')}
        destroyOnClose
        afterOpenChange={(o) => {
          if (!o) return;
          form.resetFields();
          form.setFieldsValue({ type: 'EXPENSE', isCashBank: false, isActive: true, openingBalance: 0, ...edit });
        }}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" preserve={false}>
          <Row gutter={12}>
            <Col span={8}><Form.Item name="code" label={t('code')} required><Input maxLength={20} /></Form.Item></Col>
            <Col span={16}>
              <Form.Item name="type" label={t('type')} required>
                <Select disabled={edit?.isSystem} options={LEDGER_TYPES.map((v) => ({ value: v, label: t(`ledgerTypes.${v}`) }))} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="name" label={t('name')} required><Input maxLength={100} /></Form.Item>
          <Form.Item name="nameBn" label={t('nameBn')}><Input maxLength={100} /></Form.Item>
          <Form.Item name="openingBalance" label={t('openingBalance')} help={t('openingHelp')}><InputNumber style={{ width: '100%' }} /></Form.Item>
          <Space size="large" style={{ marginTop: 12 }}>
            <Form.Item name="isCashBank" label={t('isCashBank')} valuePropName="checked"><Switch disabled={edit?.isSystem} /></Form.Item>
            <Form.Item name="isActive" label={t('active')} valuePropName="checked"><Switch disabled={edit?.isSystem} /></Form.Item>
          </Space>
          <Form.Item name="note" label={t('note')}><Input maxLength={300} /></Form.Item>
        </Form>
      </Modal>
    </>
  );
}

export default function LedgersPage() {
  return (
    <RequirePermission permission="accounts:view">
      <LedgersContent />
    </RequirePermission>
  );
}

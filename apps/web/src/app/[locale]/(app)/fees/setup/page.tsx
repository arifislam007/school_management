'use client';

import { DeleteOutlined, EditOutlined, PlusOutlined, SaveOutlined, SyncOutlined } from '@ant-design/icons';
import { FEE_KINDS, feeHeadSchema } from '@school/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, DatePicker, Empty, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Table, Tabs, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { currentYearId, useAcademicOptions, useLocalName } from '@/lib/academic';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { type FeeHead, useLedgers } from '@/lib/fees';

interface RateRow { key: string; feeHeadId?: string; groupId: string | null; amount?: number; months: string[]; examIds: string[]; dueDate: string | null }
interface RatesResponse { months: string[]; exams: { id: string; name: string; startDate: string | null }[]; rates: (Omit<RateRow, 'key'> & { id: string })[] }
interface SyncResult { students: number; exempt: number; created: number; updated: number; removed: number }

const monthName = (ym: string) => dayjs(`${ym}-01`).format('MMM YY');
const rowKey = () => Math.random().toString(36).slice(2);

function useHeads() {
  return useQuery({ queryKey: ['fee-heads'], queryFn: () => api<FeeHead[]>('/fees/heads') });
}

// =================================================================== fee table

function RatesTab() {
  const t = useTranslations('fees');
  const name = useLocalName();
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const { data: heads } = useHeads();
  const [yearId, setYearId] = useState<string>();
  const [classId, setClassId] = useState<string>();
  const [rows, setRows] = useState<RateRow[]>([]);
  const [error, setError] = useState<string>();
  const year = yearId ?? currentYearId(opts);
  const cls = opts?.classes.find((c) => c.id === classId);
  const editable = can('fees:setup');

  const data = useQuery({
    queryKey: ['fee-rates', year, classId],
    queryFn: () => api<RatesResponse>('/fees/rates', { query: { academicYearId: year, classId } }),
    enabled: Boolean(year && classId),
  });
  useEffect(() => {
    setRows((data.data?.rates ?? []).map((r) => ({ ...r, key: r.id })));
    setError(undefined);
  }, [data.data]);

  const copyFrom = async (fromClassId: string) => {
    const r = await api<RatesResponse>('/fees/rates', { query: { academicYearId: year, classId: fromClassId } });
    setRows(r.rates.map((x) => ({ ...x, groupId: null, key: rowKey() })));
  };

  const save = useMutation({
    mutationFn: () =>
      api<RatesResponse & { sync: SyncResult }>('/fees/rates', {
        method: 'PUT',
        body: {
          academicYearId: year,
          classId,
          rates: rows.filter((r) => r.feeHeadId).map(({ key: _k, ...r }) => ({ ...r, amount: r.amount ?? 0 })),
        },
      }),
    onSuccess: (r) => {
      message.success(t('generated', { ...r.sync }));
      setError(undefined);
      void queryClient.invalidateQueries({ queryKey: ['fee-rates'] });
      void queryClient.invalidateQueries({ queryKey: ['fee-account'] });
    },
    onError: (e) => setError(e instanceof ApiError && e.errors ? Object.values(e.errors).flat().join(' ') : (e as Error).message),
  });

  const update = (key: string, patch: Partial<RateRow>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const headOf = (id?: string) => heads?.find((h) => h.id === id);

  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <Select style={{ width: 120 }} value={year} onChange={setYearId} options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} />
        <Select style={{ width: 180 }} placeholder={t('class')} value={classId} onChange={setClassId} options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} />
        {editable && classId && (
          <Select
            style={{ width: 200 }}
            placeholder={t('copyFrom')}
            value={null}
            onChange={(v) => v && void copyFrom(v)}
            options={opts?.classes.filter((c) => c.id !== classId).map((c) => ({ value: c.id, label: name(c) }))}
          />
        )}
      </Space>
      {!classId && <Empty description={t('chooseClass')} />}
      {classId && (
        <>
          {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} closable onClose={() => setError(undefined)} />}
          <Table<RateRow>
            rowKey="key"
            size="small"
            loading={data.isFetching}
            dataSource={rows}
            pagination={false}
            locale={{ emptyText: t('noRates') }}
            scroll={{ x: 900 }}
            columns={[
              {
                title: t('feeHead'),
                width: 200,
                render: (_, r) => (
                  <Select
                    disabled={!editable}
                    style={{ width: '100%' }}
                    value={r.feeHeadId}
                    onChange={(v) => update(r.key, { feeHeadId: v, months: [], examIds: [], dueDate: null })}
                    options={heads?.filter((h) => h.isActive || h.id === r.feeHeadId).map((h) => ({ value: h.id, label: `${h.name} (${t(`kinds.${h.kind}`)})` }))}
                  />
                ),
              },
              ...(cls?.hasGroups
                ? [
                    {
                      title: t('group'),
                      width: 160,
                      render: (_: unknown, r: RateRow) => (
                        <Select
                          disabled={!editable}
                          style={{ width: '100%' }}
                          value={r.groupId}
                          onChange={(v) => update(r.key, { groupId: v })}
                          options={[{ value: null, label: t('allGroups') }, ...(opts?.groups.map((g) => ({ value: g.id, label: name(g) })) ?? [])]}
                        />
                      ),
                    },
                  ]
                : []),
              {
                title: `${t('amount')} (৳)`,
                width: 130,
                render: (_, r) => <InputNumber disabled={!editable} min={0} step={50} style={{ width: '100%' }} value={r.amount} onChange={(v) => update(r.key, { amount: Number(v ?? 0) })} />,
              },
              {
                title: `${t('months')} / ${t('exams')} / ${t('dueDate')}`,
                render: (_, r) => {
                  const kind = headOf(r.feeHeadId)?.kind;
                  if (kind === 'MONTHLY')
                    return (
                      <Select
                        disabled={!editable}
                        mode="multiple"
                        allowClear
                        maxTagCount="responsive"
                        style={{ width: '100%' }}
                        placeholder={t('allMonths')}
                        value={r.months}
                        onChange={(v) => update(r.key, { months: v })}
                        options={data.data?.months.map((m) => ({ value: m, label: monthName(m) }))}
                      />
                    );
                  if (kind === 'EXAM')
                    return (
                      <Select
                        disabled={!editable}
                        mode="multiple"
                        allowClear
                        maxTagCount="responsive"
                        style={{ width: '100%' }}
                        placeholder={t('allExams')}
                        value={r.examIds}
                        onChange={(v) => update(r.key, { examIds: v })}
                        options={data.data?.exams.map((e) => ({ value: e.id, label: e.name }))}
                      />
                    );
                  if (kind)
                    return (
                      <DatePicker disabled={!editable} value={r.dueDate ? dayjs(r.dueDate) : null} onChange={(d) => update(r.key, { dueDate: d ? d.format('YYYY-MM-DD') : null })} />
                    );
                  return null;
                },
              },
              { key: 'x', width: 50, render: (_, r) => editable && <Button size="small" danger icon={<DeleteOutlined />} onClick={() => setRows(rows.filter((x) => x.key !== r.key))} /> },
            ]}
          />
          {editable && (
            <Space style={{ marginTop: 16 }}>
              <Button icon={<PlusOutlined />} onClick={() => setRows([...rows, { key: rowKey(), groupId: null, months: [], examIds: [], dueDate: null }])}>{t('addRate')}</Button>
              <Button type="primary" icon={<SaveOutlined />} loading={save.isPending} onClick={() => save.mutate()}>{t('saveTable')}</Button>
            </Space>
          )}
        </>
      )}
    </>
  );
}

// =================================================================== fee heads

function HeadsTab() {
  const t = useTranslations('fees');
  const tc = useTranslations('common');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: heads, isFetching } = useHeads();
  const { data: ledgers } = useLedgers();
  const [edit, setEdit] = useState<Partial<FeeHead> | null>(null);
  const [form] = Form.useForm();
  const [error, setError] = useState<string>();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['fee-heads'] });
    void queryClient.invalidateQueries({ queryKey: ['fee-options'] });
    void queryClient.invalidateQueries({ queryKey: ['ledgers'] });
  };
  const remove = useMutation({
    mutationFn: (id: string) => api(`/fees/heads/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      message.success(tc('deleted'));
      refresh();
    },
    onError: (e) => message.error((e as Error).message),
  });
  const submit = async () => {
    const body = form.getFieldsValue(true);
    const parsed = feeHeadSchema.safeParse(body);
    if (!parsed.success) {
      form.setFields(parsed.error.issues.map((i) => ({ name: String(i.path[0]), errors: [i.message] })));
      return;
    }
    try {
      await (edit?.id ? api(`/fees/heads/${edit.id}`, { method: 'PATCH', body }) : api('/fees/heads', { method: 'POST', body }));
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
      {can('fees:setup') && (
        <Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 16 }} onClick={() => { setError(undefined); setEdit({}); }}>{t('addHead')}</Button>
      )}
      <Table<FeeHead>
        rowKey="id"
        size="small"
        loading={isFetching}
        dataSource={heads}
        pagination={false}
        columns={[
          { title: t('serial'), dataIndex: 'serial', width: 70 },
          { title: t('name'), dataIndex: 'name' },
          { title: t('nameBn'), dataIndex: 'nameBn' },
          { title: t('kind'), dataIndex: 'kind', render: (v) => <Tag>{t(`kinds.${v}`)}</Tag> },
          { title: t('ledger'), render: (_, r) => (r.ledger ? `${r.ledger.code} ${r.ledger.name}` : '') },
          { title: t('active'), dataIndex: 'isActive', render: (v) => (v ? <Tag color="green">{tc('active')}</Tag> : <Tag>{tc('inactive')}</Tag>) },
          {
            key: 'a',
            width: 90,
            render: (_, r) =>
              can('fees:setup') && (
                <Space>
                  <Button size="small" icon={<EditOutlined />} onClick={() => { setError(undefined); setEdit(r); }} />
                  <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(r.id)}>
                    <Button size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                </Space>
              ),
          },
        ]}
      />
      <Modal
        open={Boolean(edit)}
        title={edit?.id ? tc('edit') : t('addHead')}
        onCancel={() => setEdit(null)}
        onOk={submit}
        okText={tc('save')}
        cancelText={tc('cancel')}
        destroyOnClose
        afterOpenChange={(o) => {
          if (!o) return;
          form.resetFields();
          form.setFieldsValue({ kind: 'OTHER', serial: 0, isActive: true, ledgerId: null, ...edit });
        }}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="name" label={t('name')} required><Input maxLength={100} /></Form.Item>
          <Form.Item name="nameBn" label={t('nameBn')}><Input maxLength={100} /></Form.Item>
          <Form.Item name="kind" label={t('kind')} required>
            <Select options={FEE_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) }))} />
          </Form.Item>
          <Form.Item name="ledgerId" label={t('ledger')}>
            <Select options={[{ value: null, label: t('newLedger') }, ...(ledgers ?? []).filter((l) => l.type === 'INCOME').map((l) => ({ value: l.id, label: `${l.code} ${l.name}` }))]} />
          </Form.Item>
          <Space>
            <Form.Item name="serial" label={t('serial')}><InputNumber min={0} /></Form.Item>
            <Form.Item name="isActive" label={t('active')} valuePropName="checked"><Switch /></Form.Item>
          </Space>
        </Form>
      </Modal>
    </>
  );
}

// =================================================================== update dues

function GenerateTab() {
  const t = useTranslations('fees');
  const name = useLocalName();
  const { can } = useAuth();
  const { data: opts } = useAcademicOptions();
  const [yearId, setYearId] = useState<string>();
  const [classIds, setClassIds] = useState<string[]>([]);
  const year = yearId ?? currentYearId(opts);
  const run = useMutation({ mutationFn: () => api<SyncResult>('/fees/dues/generate', { method: 'POST', body: { academicYearId: year, classIds } }) });
  return (
    <>
      <Typography.Paragraph type="secondary">{t('generateHelp')}</Typography.Paragraph>
      <Space wrap>
        <Select style={{ width: 120 }} value={year} onChange={setYearId} options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} />
        <Select mode="multiple" allowClear style={{ minWidth: 280 }} placeholder={t('class')} value={classIds} onChange={setClassIds} options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} />
        <Button type="primary" icon={<SyncOutlined />} disabled={!can('fees:setup') || !year} loading={run.isPending} onClick={() => run.mutate()}>{t('generate')}</Button>
      </Space>
      {run.data && <Alert style={{ marginTop: 16 }} type="success" showIcon message={t('generated', { ...run.data })} />}
      {run.error && <Alert style={{ marginTop: 16 }} type="error" showIcon message={(run.error as Error).message} />}
    </>
  );
}

function FeeSetupContent() {
  const t = useTranslations('fees');
  return (
    <>
      <PageHeader title={t('setupTitle')} />
      <Alert type="info" showIcon style={{ marginBottom: 16 }} message={t('exemptCategories')} />
      <Card>
        <Tabs
          items={[
            { key: 'rates', label: t('rates'), children: <RatesTab /> },
            { key: 'heads', label: t('heads'), children: <HeadsTab /> },
            { key: 'generate', label: t('generate'), children: <GenerateTab /> },
          ]}
        />
      </Card>
    </>
  );
}

export default function FeeSetupPage() {
  return (
    <RequirePermission permission="fees:view">
      <FeeSetupContent />
    </RequirePermission>
  );
}

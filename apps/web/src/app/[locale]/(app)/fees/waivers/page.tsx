'use client';

import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { WAIVER_TYPES, waiverSchema } from '@school/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, Tag } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { StudentPicker } from '@/components/student-picker';
import { Link } from '@/i18n/routing';
import { currentYearId, useAcademicOptions } from '@/lib/academic';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { taka, useFeeOptions } from '@/lib/fees';

interface Waiver {
  id: string;
  studentId: string;
  student: { id: string; studentCode: string; name: string } | null;
  academicYearId: string;
  year: string;
  feeHeadId: string | null;
  feeHead: string | null;
  type: 'PERCENT' | 'AMOUNT';
  value: number;
  reason: string;
  createdAt: string;
}

function WaiversContent() {
  const t = useTranslations('fees');
  const tc = useTranslations('common');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const { data: feeOpts } = useFeeOptions();
  const [yearId, setYearId] = useState<string>();
  const year = yearId ?? currentYearId(opts);
  const [edit, setEdit] = useState<Partial<Waiver> | null>(null);
  const [form] = Form.useForm();
  const [error, setError] = useState<string>();

  const list = useQuery({ queryKey: ['waivers', year], queryFn: () => api<Waiver[]>('/fees/waivers', { query: { academicYearId: year } }), enabled: Boolean(year) });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['waivers'] });
    void queryClient.invalidateQueries({ queryKey: ['fee-account'] });
  };
  const remove = useMutation({
    mutationFn: (id: string) => api(`/fees/waivers/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      message.success(tc('deleted'));
      refresh();
    },
    onError: (e) => message.error((e as Error).message),
  });

  const submit = async () => {
    const body = { ...form.getFieldsValue(true), academicYearId: form.getFieldValue('academicYearId') ?? year };
    const parsed = waiverSchema.safeParse(body);
    if (!parsed.success) {
      form.setFields(parsed.error.issues.map((i) => ({ name: String(i.path[0]), errors: [i.message] })));
      return;
    }
    try {
      await (edit?.id ? api(`/fees/waivers/${edit.id}`, { method: 'PATCH', body }) : api('/fees/waivers', { method: 'POST', body }));
      message.success(tc('saved'));
      setEdit(null);
      refresh();
    } catch (e) {
      if (e instanceof ApiError && e.errors) form.setFields(Object.entries(e.errors).map(([name, errors]) => ({ name, errors })));
      setError((e as Error).message);
    }
  };

  return (
    <>
      <PageHeader
        title={t('waiversTitle')}
        extra={can('fees:waiver') && <Button type="primary" icon={<PlusOutlined />} onClick={() => { setError(undefined); setEdit({}); }}>{t('addWaiver')}</Button>}
      />
      <Alert type="info" showIcon style={{ marginBottom: 16 }} message={t('exemptCategories')} />
      <Card>
        <Select style={{ width: 140, marginBottom: 16 }} value={year} onChange={setYearId} options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} />
        <Table<Waiver>
          rowKey="id"
          size="small"
          loading={list.isFetching}
          dataSource={list.data}
          scroll={{ x: 800 }}
          columns={[
            { title: t('student'), render: (_, r) => (r.student ? <Link href={`/fees/collect?student=${r.studentId}`}>{r.student.studentCode} · {r.student.name}</Link> : '—') },
            { title: t('feeHead'), dataIndex: 'feeHead', render: (v) => v ?? <Tag>{t('allHeads')}</Tag> },
            { title: t('waiver'), width: 120, render: (_, r) => (r.type === 'PERCENT' ? `${r.value}%` : `৳ ${taka(r.value)}`) },
            { title: t('reason'), dataIndex: 'reason' },
            { title: t('date'), dataIndex: 'createdAt', width: 110, render: (v) => dayjs(v).format('DD MMM YYYY') },
            {
              key: 'a',
              width: 90,
              render: (_, r) =>
                can('fees:waiver') && (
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
      </Card>
      <Modal
        open={Boolean(edit)}
        title={edit?.id ? tc('edit') : t('addWaiver')}
        onCancel={() => setEdit(null)}
        onOk={submit}
        okText={tc('save')}
        cancelText={tc('cancel')}
        destroyOnClose
        afterOpenChange={(o) => {
          if (!o) return;
          form.resetFields();
          form.setFieldsValue({ type: 'PERCENT', academicYearId: year, feeHeadId: null, ...edit });
        }}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="studentId" label={t('student')} required>
            <StudentPicker placeholder={edit?.student ? `${edit.student.studentCode} · ${edit.student.name}` : t('findStudent')} />
          </Form.Item>
          <Form.Item name="academicYearId" label={t('year')} required>
            <Select options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} />
          </Form.Item>
          <Form.Item name="feeHeadId" label={t('feeHead')}>
            <Select options={[{ value: null, label: t('allHeads') }, ...(feeOpts?.heads.map((h) => ({ value: h.id, label: h.name })) ?? [])]} />
          </Form.Item>
          <Space>
            <Form.Item name="type" label={t('type')} required>
              <Select style={{ width: 180 }} options={WAIVER_TYPES.map((v) => ({ value: v, label: t(`waiverTypes.${v}`) }))} />
            </Form.Item>
            <Form.Item name="value" label={t('value')} required>
              <InputNumber min={0.01} style={{ width: 140 }} />
            </Form.Item>
          </Space>
          <Form.Item name="reason" label={t('reason')} required>
            <Input maxLength={300} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}

export default function WaiversPage() {
  return (
    <RequirePermission permission="fees:view">
      <WaiversContent />
    </RequirePermission>
  );
}

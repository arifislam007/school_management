'use client';

import { DeleteOutlined, EditOutlined, FilePdfOutlined, PlusOutlined, UploadOutlined } from '@ant-design/icons';
import { NOTICE_AUDIENCES, noticeSchema, type Paginated } from '@school/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Row, Select, Space, Switch, Table, Tag, Tooltip, Upload } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { useAcademicOptions, useLocalName } from '@/lib/academic';
import { api, apiBlob, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface NoticeRow {
  id: string;
  title: string;
  heading: string | null;
  body: string | null;
  serial: number;
  publishDate: string;
  audience: 'ALL' | 'CLASS' | 'STAFF';
  classIds: string[];
  isPublished: boolean;
  hasPdf: boolean;
}

function NoticesContent() {
  const t = useTranslations('notice');
  const tc = useTranslations('common');
  const name = useLocalName();
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const [q, setQ] = useState({ page: 1, pageSize: 20, search: '' });
  const [edit, setEdit] = useState<Partial<NoticeRow> | null>(null);
  const [form] = Form.useForm();
  const [error, setError] = useState<string>();
  const audience = Form.useWatch('audience', form);

  const list = useQuery({
    queryKey: ['notices', q],
    queryFn: () => api<Paginated<NoticeRow>>('/notices', { query: q }),
    placeholderData: keepPreviousData,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['notices'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const remove = useMutation({
    mutationFn: (id: string) => api(`/notices/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      message.success(tc('deleted'));
      refresh();
    },
  });

  const submit = async () => {
    const v = form.getFieldsValue(true);
    const body = { ...v, publishDate: v.publishDate ? dayjs(v.publishDate).format('YYYY-MM-DD') : '', classIds: v.classIds ?? [] };
    const parsed = noticeSchema.safeParse(body);
    if (!parsed.success) {
      form.setFields(parsed.error.issues.map((i) => ({ name: String(i.path[0]), errors: [i.message] })));
      return;
    }
    try {
      await (edit?.id ? api(`/notices/${edit.id}`, { method: 'PATCH', body }) : api('/notices', { method: 'POST', body }));
      message.success(tc('saved'));
      setEdit(null);
      refresh();
    } catch (e) {
      if (e instanceof ApiError && e.errors) form.setFields(Object.entries(e.errors).map(([n, errors]) => ({ name: n, errors })));
      setError((e as Error).message);
    }
  };

  const uploadPdf = async (id: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      await api(`/notices/${id}/pdf`, { method: 'POST', body: fd });
      message.success(tc('saved'));
      refresh();
    } catch (e) {
      message.error((e as Error).message);
    }
    return false;
  };
  const viewPdf = async (id: string) => {
    try {
      const blob = await apiBlob(`/notices/${id}/pdf`);
      window.open(URL.createObjectURL(blob), '_blank', 'noopener');
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  return (
    <>
      <PageHeader
        title={t('title')}
        extra={can('notice:create') && <Button type="primary" icon={<PlusOutlined />} onClick={() => { setError(undefined); setEdit({}); }}>{t('add')}</Button>}
      />
      <Card>
        <Input.Search allowClear placeholder={tc('search')} style={{ width: 260, marginBottom: 16 }} onSearch={(search) => setQ({ ...q, search, page: 1 })} />
        <Table<NoticeRow>
          rowKey="id"
          loading={list.isFetching}
          dataSource={list.data?.items}
          scroll={{ x: 800 }}
          pagination={{ current: q.page, pageSize: q.pageSize, total: list.data?.total, onChange: (page) => setQ({ ...q, page }) }}
          columns={[
            { title: t('publishDate'), dataIndex: 'publishDate', width: 120, render: (v) => dayjs(v).format('DD MMM YYYY') },
            { title: t('titleField'), dataIndex: 'title' },
            { title: t('audience'), dataIndex: 'audience', render: (v: NoticeRow['audience']) => t(`audiences.${v}`) },
            { title: '', dataIndex: 'isPublished', width: 100, render: (v) => (v ? <Tag color="green">{t('published')}</Tag> : <Tag>{t('draft')}</Tag>) },
            {
              title: t('pdf'),
              width: 120,
              render: (_, r) => (
                <Space>
                  {r.hasPdf && <Tooltip title={t('viewPdf')}><Button size="small" icon={<FilePdfOutlined />} onClick={() => viewPdf(r.id)} /></Tooltip>}
                  {can('notice:update') && (
                    <Upload accept="application/pdf" showUploadList={false} beforeUpload={(f) => uploadPdf(r.id, f)}>
                      <Tooltip title={t('uploadPdf')}><Button size="small" icon={<UploadOutlined />} /></Tooltip>
                    </Upload>
                  )}
                </Space>
              ),
            },
            {
              key: 'a',
              width: 100,
              render: (_, r) => (
                <Space>
                  {can('notice:update') && <Button size="small" icon={<EditOutlined />} onClick={() => { setError(undefined); setEdit(r); }} />}
                  {can('notice:delete') && (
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
        width={720}
        title={edit?.id ? t('editTitle') : t('add')}
        onCancel={() => setEdit(null)}
        onOk={submit}
        okText={tc('save')}
        cancelText={tc('cancel')}
        destroyOnClose
        afterOpenChange={(o) => {
          if (!o) return;
          form.resetFields();
          form.setFieldsValue({
            audience: 'ALL',
            isPublished: true,
            serial: 0,
            ...edit,
            publishDate: edit?.publishDate ? dayjs(edit.publishDate) : dayjs(),
          });
        }}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="title" label={t('titleField')} required><Input maxLength={200} /></Form.Item>
          <Form.Item name="heading" label={t('heading')}><Input maxLength={300} /></Form.Item>
          <Form.Item name="body" label={t('body')}><Input.TextArea rows={5} maxLength={10000} /></Form.Item>
          <Row gutter={16}>
            <Col xs={12} md={6}><Form.Item name="publishDate" label={t('publishDate')} required><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col xs={12} md={6}><Form.Item name="serial" label={t('serial')}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
            <Col xs={12} md={8}>
              <Form.Item name="audience" label={t('audience')}>
                <Select options={NOTICE_AUDIENCES.map((a) => ({ value: a, label: t(`audiences.${a}`) }))} />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}><Form.Item name="isPublished" label={t('published')} valuePropName="checked"><Switch /></Form.Item></Col>
          </Row>
          {audience === 'CLASS' && (
            <Form.Item name="classIds" label={t('classes')} required>
              <Select mode="multiple" options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </>
  );
}

export default function NoticesAdminPage() {
  return (
    <RequirePermission permission="notice:view">
      <NoticesContent />
    </RequirePermission>
  );
}

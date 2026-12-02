'use client';

import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { setupSchemas, type SetupEntity } from '@school/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Col,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Switch,
  Table,
  type TableColumnsType,
} from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Row = Record<string, any> & { id: string };

export interface FieldDef {
  name: string;
  type: 'text' | 'number' | 'switch' | 'select' | 'date';
  required?: boolean;
  options?: { value: string; label: string }[];
  /** Hide the field depending on the other values in the form. */
  hidden?: (values: Record<string, any>) => boolean;
  /** Narrow the select options depending on other values. */
  filterOptions?: (values: Record<string, any>) => { value: string; label: string }[];
  allowClear?: boolean;
  span?: number;
}

export interface FilterDef {
  name: string;
  placeholder: string;
  options: { value: string; label: string }[];
}

export interface TabConfig {
  entity: SetupEntity;
  columns: TableColumnsType<Row>;
  fields: FieldDef[];
  defaults: Record<string, any>;
  filters?: FilterDef[];
  searchable?: boolean;
}

/** List + add/edit/delete for one academic setup list. */
export function SetupTab({ config }: { config: TabConfig }) {
  const t = useTranslations();
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const [editing, setEditing] = useState<Row | null>(null);
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string>();
  const [filters, setFilters] = useState<Record<string, string | undefined>>({});
  const values = Form.useWatch([], form) ?? {};

  const key = ['setup', config.entity, filters];
  const { data, isFetching } = useQuery({
    queryKey: key,
    queryFn: () => api<Row[]>(`/academic/setup/${config.entity}`, { query: filters }),
  });

  const afterChange = () => {
    void queryClient.invalidateQueries({ queryKey: ['setup'] });
    void queryClient.invalidateQueries({ queryKey: ['academic-options'] });
  };

  const save = useMutation({
    mutationFn: (body: Record<string, any>) =>
      editing
        ? api(`/academic/setup/${config.entity}/${editing.id}`, { method: 'PATCH', body })
        : api(`/academic/setup/${config.entity}`, { method: 'POST', body }),
    onSuccess: () => {
      message.success(t('common.saved'));
      setOpen(false);
      afterChange();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.errors) {
        form.setFields(Object.entries(err.errors).map(([name, errors]) => ({ name, errors })));
      }
      setFormError((err as Error).message);
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/academic/setup/${config.entity}/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      message.success(t('common.deleted'));
      afterChange();
    },
    onError: (err) => message.error((err as Error).message, 6),
  });

  const openForm = (row: Row | null) => {
    setEditing(row);
    setFormError(undefined);
    form.resetFields();
    const initial: Record<string, any> = { ...config.defaults };
    if (row) {
      for (const f of config.fields) {
        const v = row[f.name];
        initial[f.name] = f.type === 'date' && v ? dayjs(v) : v;
      }
    }
    form.setFieldsValue(initial);
    setOpen(true);
  };

  const submit = async () => {
    const raw = form.getFieldsValue(true);
    const body: Record<string, any> = {};
    for (const f of config.fields) {
      if (f.hidden?.(raw)) continue;
      const v = raw[f.name];
      body[f.name] = f.type === 'date' ? (v ? dayjs(v).format('YYYY-MM-DD') : null) : (v ?? null);
    }
    // Same Zod schema as the API, so mistakes are shown before sending.
    const parsed = setupSchemas[config.entity].safeParse(body);
    if (!parsed.success) {
      form.setFields(
        parsed.error.issues.map((i) => ({ name: String(i.path[0]), errors: [i.message] })),
      );
      return;
    }
    save.mutate(body);
  };

  const label = (name: string) => t(`academic.fields.${name}` as 'academic.fields.name');

  const renderInput = (f: FieldDef): ReactNode => {
    switch (f.type) {
      case 'number':
        return <InputNumber style={{ width: '100%' }} />;
      case 'switch':
        return <Switch />;
      case 'date':
        return <DatePicker style={{ width: '100%' }} />;
      case 'select':
        return (
          <Select
            showSearch
            optionFilterProp="label"
            allowClear={f.allowClear}
            options={f.filterOptions ? f.filterOptions(values) : f.options}
          />
        );
      default:
        return <Input />;
    }
  };

  const columns: TableColumnsType<Row> = [
    ...config.columns,
    {
      title: t('common.actions'),
      key: 'actions',
      width: 110,
      render: (_, row) => (
        <Space>
          {can('academic_setup:update') && (
            <Button size="small" icon={<EditOutlined />} onClick={() => openForm(row)} />
          )}
          {can('academic_setup:delete') && (
            <Popconfirm title={t('common.confirmDelete')} onConfirm={() => remove.mutate(row.id)}>
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <>
      <Space wrap style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
        <Space wrap>
          {config.searchable !== false && (
            <Input.Search
              allowClear
              placeholder={t('common.search')}
              style={{ width: 220 }}
              onSearch={(search) => setFilters((f) => ({ ...f, search: search || undefined }))}
            />
          )}
          {config.filters?.map((f) => (
            <Select
              key={f.name}
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder={f.placeholder}
              style={{ width: 200 }}
              options={f.options}
              onChange={(v) => setFilters((cur) => ({ ...cur, [f.name]: v }))}
            />
          ))}
        </Space>
        {can('academic_setup:create') && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openForm(null)}>
            {t('academic.add')}
          </Button>
        )}
      </Space>

      <Table<Row>
        rowKey="id"
        size="middle"
        loading={isFetching}
        dataSource={data}
        columns={columns}
        scroll={{ x: 700 }}
        pagination={{ pageSize: 50, hideOnSinglePage: true }}
      />

      <Modal
        open={open}
        title={`${editing ? t('academic.editTitle') : t('academic.add')}: ${t(`academic.tabs.${config.entity}`)}`}
        onCancel={() => setOpen(false)}
        onOk={submit}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        confirmLoading={save.isPending}
        width={640}
        destroyOnClose
      >
        {formError && <Alert type="error" showIcon message={formError} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" preserve={false}>
          <Row gutter={16}>
            {config.fields
              .filter((f) => !f.hidden?.(values))
              .map((f) => (
                <Col key={f.name} xs={24} md={f.span ?? 12}>
                  <Form.Item
                    name={f.name}
                    label={label(f.name)}
                    required={f.required}
                    valuePropName={f.type === 'switch' ? 'checked' : 'value'}
                  >
                    {renderInput(f)}
                  </Form.Item>
                </Col>
              ))}
          </Row>
        </Form>
      </Modal>
    </>
  );
}

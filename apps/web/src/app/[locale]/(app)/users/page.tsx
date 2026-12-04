'use client';

import { DeleteOutlined, EditOutlined, KeyOutlined, PlusOutlined, SignatureOutlined } from '@ant-design/icons';
import { zodResolver } from '@hookform/resolvers/zod';
import { adminResetPasswordSchema, type Paginated } from '@school/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Form, Input, Modal, Popconfirm, Select, Space, Table, Tag, Tooltip } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { applyServerErrors, Field } from '@/lib/form';
import type { RoleRow, UserRow } from '@/lib/types';
import { UserFormModal } from './user-form';
import { SignatureBox } from '@/components/signature-box';

function ResetPasswordModal({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const t = useTranslations();
  const { message } = App.useApp();
  const [error, setError] = useState<string>();
  const form = useForm<{ newPassword: string }>({
    resolver: zodResolver(adminResetPasswordSchema),
    defaultValues: { newPassword: '' },
  });
  const reset = useMutation({
    mutationFn: (v: { newPassword: string }) => api(`/users/${user?.id}/reset-password`, { method: 'POST', body: v }),
    onSuccess: () => {
      message.success(t('users.resetPasswordDone'));
      form.reset();
      onClose();
    },
    onError: (err) => setError(applyServerErrors(err, form.setError)),
  });
  return (
    <Modal
      open={Boolean(user)}
      title={`${t('users.resetPassword')}: ${user?.username ?? ''}`}
      onCancel={onClose}
      onOk={form.handleSubmit((v) => reset.mutate(v))}
      confirmLoading={reset.isPending}
      okText={t('common.save')}
      cancelText={t('common.cancel')}
      destroyOnClose
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Form layout="vertical">
        <Field
          control={form.control}
          name="newPassword"
          label={t('auth.newPassword')}
          help={t('users.initialPasswordHelp')}
          render={(f) => <Input.Password {...f} autoComplete="new-password" />}
        />
      </Form>
    </Modal>
  );
}

function UsersContent() {
  const t = useTranslations();
  const { can, user: me } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState({ page: 1, pageSize: 20, search: '', userType: '', roleId: '', isActive: '' });
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [resetting, setResetting] = useState<UserRow | null>(null);
  const [signing, setSigning] = useState<UserRow | null>(null);

  const users = useQuery({
    queryKey: ['users', query],
    queryFn: () => api<Paginated<UserRow>>('/users', { query }),
    placeholderData: keepPreviousData,
  });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<RoleRow[]>('/roles'), enabled: can('roles:view') });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/users/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      message.success(t('common.deleted'));
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => message.error((err as Error).message),
  });

  const roleOptions = (roles.data ?? []).map((r) => ({ value: r.id, label: r.name }));

  return (
    <>
      <PageHeader
        title={t('users.title')}
        extra={
          can('users:create') && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              {t('users.add')}
            </Button>
          )
        }
      />
      <Card>
        <Space wrap style={{ marginBottom: 16 }}>
          <Input.Search
            allowClear
            placeholder={t('common.search')}
            onSearch={(search) => setQuery((q) => ({ ...q, search, page: 1 }))}
            style={{ width: 240 }}
          />
          <Select
            style={{ width: 150 }}
            value={query.userType}
            onChange={(userType) => setQuery((q) => ({ ...q, userType, page: 1 }))}
            options={[
              { value: '', label: `${t('users.userType')}: ${t('common.all')}` },
              ...(['ADMIN', 'TEACHER', 'STAFF'] as const).map((v) => ({ value: v, label: t(`users.types.${v}`) })),
            ]}
          />
          <Select
            style={{ width: 180 }}
            value={query.roleId}
            onChange={(roleId) => setQuery((q) => ({ ...q, roleId, page: 1 }))}
            options={[{ value: '', label: `${t('users.roles')}: ${t('common.all')}` }, ...roleOptions]}
          />
          <Select
            style={{ width: 150 }}
            value={query.isActive}
            onChange={(isActive) => setQuery((q) => ({ ...q, isActive, page: 1 }))}
            options={[
              { value: '', label: `${t('common.status')}: ${t('common.all')}` },
              { value: 'true', label: t('common.active') },
              { value: 'false', label: t('common.inactive') },
            ]}
          />
        </Space>
        <Table<UserRow>
          rowKey="id"
          loading={users.isFetching}
          dataSource={users.data?.items}
          scroll={{ x: 900 }}
          pagination={{
            current: query.page,
            pageSize: query.pageSize,
            total: users.data?.total,
            showSizeChanger: true,
            onChange: (page, pageSize) => setQuery((q) => ({ ...q, page, pageSize })),
          }}
          columns={[
            { title: t('auth.username'), dataIndex: 'username' },
            { title: t('users.fullName'), dataIndex: 'fullName' },
            { title: t('users.mobile'), dataIndex: 'mobile' },
            { title: t('users.userType'), dataIndex: 'userType', render: (v: UserRow['userType']) => t(`users.types.${v}`) },
            {
              title: t('users.roles'),
              dataIndex: 'roles',
              render: (rs: UserRow['roles']) => rs.map((r) => <Tag key={r.id}>{r.name}</Tag>),
            },
            {
              title: t('common.status'),
              dataIndex: 'isActive',
              render: (v: boolean) =>
                v ? <Tag color="green">{t('common.active')}</Tag> : <Tag>{t('common.inactive')}</Tag>,
            },
            {
              title: t('users.lastLogin'),
              dataIndex: 'lastLoginAt',
              render: (v: string | null) => (v ? dayjs(v).format('DD MMM YYYY, HH:mm') : t('users.never')),
            },
            {
              title: t('common.actions'),
              key: 'actions',
              fixed: 'right',
              render: (_, row) => (
                <Space>
                  {can('users:update') && (
                    <Tooltip title={t('common.edit')}>
                      <Button
                        size="small"
                        icon={<EditOutlined />}
                        onClick={() => {
                          setEditing(row);
                          setFormOpen(true);
                        }}
                      />
                    </Tooltip>
                  )}
                  {can('users:update') && (
                    <Tooltip title={t('users.resetPassword')}>
                      <Button size="small" icon={<KeyOutlined />} onClick={() => setResetting(row)} />
                    </Tooltip>
                  )}
                  {can('users:view') && (
                    <Tooltip title={t('signature.userTitle')}>
                      <Button size="small" type={row.hasSignature ? 'primary' : 'default'} ghost={row.hasSignature} icon={<SignatureOutlined />} onClick={() => setSigning(row)} />
                    </Tooltip>
                  )}
                  {can('users:delete') && row.id !== me?.id && (
                    <Popconfirm title={t('common.confirmDelete')} onConfirm={() => remove.mutate(row.id)}>
                      <Button size="small" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <UserFormModal open={formOpen} user={editing} roles={roles.data ?? []} onClose={() => setFormOpen(false)} />
      <ResetPasswordModal user={resetting} onClose={() => setResetting(null)} />
      <Modal open={Boolean(signing)} title={`${t('signature.userTitle')}: ${signing?.fullName ?? ''}`} footer={null} onCancel={() => setSigning(null)} destroyOnClose>
        {signing && (
          <SignatureBox
            path={`/users/${signing.id}/signature`}
            editable={can('users:update')}
            onChange={() => void queryClient.invalidateQueries({ queryKey: ['users'] })}
          />
        )}
      </Modal>
    </>
  );
}

export default function UsersPage() {
  return (
    <RequirePermission permission="users:view">
      <UsersContent />
    </RequirePermission>
  );
}

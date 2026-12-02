'use client';

import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Checkbox, Drawer, Form, Input, Popconfirm, Space, Table, Tag } from 'antd';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { MenuDef, RoleRow } from '@/lib/types';

const SUPER_ADMIN = 'SuperAdmin';

function PermissionMatrix({
  catalog,
  value,
  onChange,
  disabled,
}: {
  catalog: MenuDef[];
  value: Set<string>;
  onChange: (next: Set<string>) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('roles');
  const locale = useLocale();
  const allActions = useMemo(() => [...new Set(catalog.flatMap((m) => m.actions))], [catalog]);

  const toggle = (keys: string[], on: boolean) => {
    const next = new Set(value);
    keys.forEach((k) => (on ? next.add(k) : next.delete(k)));
    onChange(next);
  };

  return (
    <Table<MenuDef>
      className="perm-matrix"
      size="small"
      rowKey="key"
      pagination={false}
      scroll={{ x: 'max-content' }}
      dataSource={catalog}
      columns={[
        {
          title: t('menu'),
          key: 'menu',
          fixed: 'left',
          render: (_, m) => {
            const keys = m.actions.map((a) => `${m.key}:${a}`);
            const count = keys.filter((k) => value.has(k)).length;
            return (
              <Checkbox
                disabled={disabled}
                checked={count === keys.length}
                indeterminate={count > 0 && count < keys.length}
                onChange={(e) => toggle(keys, e.target.checked)}
              >
                {locale === 'bn' ? m.labelBn : m.label}
              </Checkbox>
            );
          },
        },
        ...allActions.map((action) => ({
          title: t(`actions.${action}` as 'actions.view'),
          key: action,
          align: 'center' as const,
          render: (_: unknown, m: MenuDef) => {
            if (!m.actions.includes(action)) return null;
            const key = `${m.key}:${action}`;
            return (
              <Checkbox disabled={disabled} checked={value.has(key)} onChange={(e) => toggle([key], e.target.checked)} />
            );
          },
        })),
      ]}
    />
  );
}

function RoleDrawer({
  open,
  role,
  catalog,
  onClose,
}: {
  open: boolean;
  role: RoleRow | null;
  catalog: MenuDef[];
  onClose: () => void;
}) {
  const t = useTranslations();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [perms, setPerms] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string>();
  const isSuper = role?.isSystem && role.name === SUPER_ADMIN;

  useEffect(() => {
    if (!open) return;
    setError(undefined);
    setName(role?.name ?? '');
    setDescription(role?.description ?? '');
    setPerms(new Set(role?.permissions ?? []));
  }, [open, role]);

  const save = useMutation({
    mutationFn: () => {
      const body = isSuper
        ? { description }
        : { name, description, permissions: [...perms] };
      return role
        ? api(`/roles/${role.id}`, { method: 'PATCH', body })
        : api('/roles', { method: 'POST', body });
    },
    onSuccess: () => {
      message.success(t('common.saved'));
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
      onClose();
    },
    onError: (err) => {
      const e = err as ApiError;
      setError(e.errors ? Object.values(e.errors).flat().join(', ') : e.message);
    },
  });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={role ? role.name : t('roles.add')}
      width={Math.min(1100, typeof window === 'undefined' ? 1100 : window.innerWidth)}
      destroyOnClose
      extra={
        <Space>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {t('common.save')}
          </Button>
        </Space>
      }
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Form layout="vertical">
        <Space wrap style={{ width: '100%' }} align="start">
          <Form.Item label={t('roles.name')} required style={{ minWidth: 260 }}>
            <Input value={name} onChange={(e) => setName(e.target.value)} disabled={role?.isSystem} />
          </Form.Item>
          <Form.Item label={t('roles.description')} style={{ minWidth: 360 }}>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </Form.Item>
        </Space>
      </Form>
      {isSuper && <Alert type="info" showIcon message={t('roles.superAdminNote')} style={{ marginBottom: 16 }} />}
      <PermissionMatrix catalog={catalog} value={perms} onChange={setPerms} disabled={isSuper} />
    </Drawer>
  );
}

function RolesContent() {
  const t = useTranslations();
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [drawer, setDrawer] = useState<{ open: boolean; role: RoleRow | null }>({ open: false, role: null });

  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<RoleRow[]>('/roles') });
  const catalog = useQuery({
    queryKey: ['permission-catalog'],
    queryFn: () => api<MenuDef[]>('/roles/permission-catalog'),
    staleTime: Infinity,
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/roles/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      message.success(t('common.deleted'));
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err) => message.error((err as Error).message),
  });

  return (
    <>
      <PageHeader
        title={t('roles.title')}
        extra={
          can('roles:create') && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setDrawer({ open: true, role: null })}>
              {t('roles.add')}
            </Button>
          )
        }
      />
      <Card>
        <Table<RoleRow>
          rowKey="id"
          loading={roles.isLoading}
          dataSource={roles.data}
          pagination={false}
          scroll={{ x: 700 }}
          columns={[
            {
              title: t('roles.name'),
              dataIndex: 'name',
              render: (v: string, r) => (
                <Space>
                  {v}
                  {r.isSystem && <Tag color="blue">{t('roles.system')}</Tag>}
                </Space>
              ),
            },
            { title: t('roles.description'), dataIndex: 'description' },
            {
              title: t('roles.permissions'),
              dataIndex: 'permissions',
              render: (p: string[], r) => (r.isSystem && r.name === SUPER_ADMIN ? t('common.all') : p.length),
            },
            { title: t('roles.users'), dataIndex: 'userCount' },
            {
              title: t('common.actions'),
              key: 'actions',
              render: (_, row) => (
                <Space>
                  {can('roles:update') && (
                    <Button size="small" icon={<EditOutlined />} onClick={() => setDrawer({ open: true, role: row })} />
                  )}
                  {can('roles:delete') && !row.isSystem && (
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
      <RoleDrawer
        open={drawer.open}
        role={drawer.role}
        catalog={catalog.data ?? []}
        onClose={() => setDrawer({ open: false, role: null })}
      />
    </>
  );
}

export default function RolesPage() {
  return (
    <RequirePermission permission="roles:view">
      <RolesContent />
    </RequirePermission>
  );
}

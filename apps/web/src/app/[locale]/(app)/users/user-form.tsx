'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { createUserSchema, updateUserSchema } from '@school/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Col, Form, Input, Modal, Row, Select, Switch } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '@/lib/api';
import { applyServerErrors, Field } from '@/lib/form';
import type { RoleRow, UserRow } from '@/lib/types';

interface Values {
  username: string;
  fullName: string;
  email?: string;
  mobile?: string;
  designation?: string;
  userType: 'ADMIN' | 'TEACHER' | 'STAFF';
  password: string;
  roleIds: string[];
  isActive: boolean;
}

const empty: Values = {
  username: '',
  fullName: '',
  email: '',
  mobile: '',
  designation: '',
  userType: 'TEACHER',
  password: '',
  roleIds: [],
  isActive: true,
};

export function UserFormModal({
  open,
  user,
  roles,
  onClose,
}: {
  open: boolean;
  user: UserRow | null;
  roles: RoleRow[];
  onClose: () => void;
}) {
  const t = useTranslations();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const isEdit = Boolean(user);

  const form = useForm<Values>({
    // Edit mode ignores username/password, so validate with the update schema.
    resolver: zodResolver(isEdit ? updateUserSchema : createUserSchema) as never,
    defaultValues: empty,
  });

  useEffect(() => {
    if (!open) return;
    setError(undefined);
    form.reset(
      user
        ? {
            ...empty,
            username: user.username,
            fullName: user.fullName,
            email: user.email ?? '',
            mobile: user.mobile ?? '',
            designation: user.designation ?? '',
            userType: user.userType,
            roleIds: user.roles.map((r) => r.id),
            isActive: user.isActive,
          }
        : empty,
    );
  }, [open, user, form]);

  const save = useMutation({
    mutationFn: (values: Values) => {
      if (user) {
        const { fullName, email, mobile, designation, userType, roleIds, isActive } = values;
        return api(`/users/${user.id}`, {
          method: 'PATCH',
          body: { fullName, email, mobile, designation, userType, roleIds, isActive },
        });
      }
      return api('/users', { method: 'POST', body: values });
    },
    onSuccess: () => {
      message.success(t('common.saved'));
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      onClose();
    },
    onError: (err) => setError(applyServerErrors(err, form.setError)),
  });

  return (
    <Modal
      open={open}
      title={isEdit ? t('users.editTitle') : t('users.add')}
      onCancel={onClose}
      onOk={form.handleSubmit((v) => save.mutate(v))}
      okText={t('common.save')}
      cancelText={t('common.cancel')}
      confirmLoading={save.isPending}
      width={720}
      destroyOnClose
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Form layout="vertical">
        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Field
              control={form.control}
              name="username"
              label={t('auth.username')}
              required
              render={(f) => <Input {...f} disabled={isEdit} autoComplete="off" />}
            />
          </Col>
          <Col xs={24} md={12}>
            <Field control={form.control} name="fullName" label={t('users.fullName')} required render={(f) => <Input {...f} />} />
          </Col>
          <Col xs={24} md={12}>
            <Field control={form.control} name="mobile" label={t('users.mobile')} render={(f) => <Input {...f} placeholder="01XXXXXXXXX" />} />
          </Col>
          <Col xs={24} md={12}>
            <Field control={form.control} name="email" label={t('users.email')} render={(f) => <Input {...f} type="email" />} />
          </Col>
          <Col xs={24} md={12}>
            <Field
              control={form.control}
              name="userType"
              label={t('users.userType')}
              required
              render={(f) => (
                <Select
                  {...f}
                  options={(['ADMIN', 'TEACHER', 'STAFF'] as const).map((v) => ({ value: v, label: t(`users.types.${v}`) }))}
                />
              )}
            />
          </Col>
          <Col xs={24} md={12}>
            <Field control={form.control} name="designation" label={t('users.designation')} render={(f) => <Input {...f} />} />
          </Col>
          <Col xs={24} md={isEdit ? 24 : 12}>
            <Field
              control={form.control}
              name="roleIds"
              label={t('users.roles')}
              required
              render={(f) => (
                <Select {...f} mode="multiple" options={roles.map((r) => ({ value: r.id, label: r.name }))} />
              )}
            />
          </Col>
          {!isEdit && (
            <Col xs={24} md={12}>
              <Field
                control={form.control}
                name="password"
                label={t('users.initialPassword')}
                required
                help={t('users.initialPasswordHelp')}
                render={(f) => <Input.Password {...f} autoComplete="new-password" />}
              />
            </Col>
          )}
          <Col xs={24}>
            <Field
              control={form.control}
              name="isActive"
              label={t('common.status')}
              render={({ value, onChange }) => (
                <Switch
                  checked={value}
                  onChange={onChange}
                  checkedChildren={t('common.active')}
                  unCheckedChildren={t('common.inactive')}
                />
              )}
            />
          </Col>
        </Row>
      </Form>
    </Modal>
  );
}

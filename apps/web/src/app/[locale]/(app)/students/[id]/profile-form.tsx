'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { BLOOD_GROUPS, GENDERS, RELIGIONS, updateStudentSchema, type UpdateStudentInput } from '@school/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Checkbox, Col, DatePicker, Divider, Form, Input, Row, Select } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm, type Path } from 'react-hook-form';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { applyServerErrors, Field } from '@/lib/form';
import type { StudentDetail } from '../types';

type Values = UpdateStudentInput;
const ADDRESS_KEYS = ['village', 'postOffice', 'upazila', 'district'] as const;

const toForm = (s: StudentDetail): Values => ({
  studentCode: s.studentCode,
  name: s.name,
  nameBn: s.nameBn ?? '',
  gender: s.gender,
  religion: s.religion as Values['religion'],
  dateOfBirth: s.dateOfBirth ? s.dateOfBirth.slice(0, 10) : '',
  bloodGroup: (s.bloodGroup ?? '') as Values['bloodGroup'],
  birthRegNo: s.birthRegNo ?? '',
  mobile: s.mobile ?? '',
  email: s.email ?? '',
  fatherName: s.fatherName ?? '',
  motherName: s.motherName ?? '',
  guardianName: s.guardianName ?? '',
  guardianRelation: s.guardianRelation ?? '',
  guardianMobile: s.guardianMobile ?? '',
  presentAddress: { ...s.presentAddress },
  permanentAddress: { ...s.permanentAddress },
});

export function ProfileForm({ student }: { student: StudentDetail }) {
  const t = useTranslations();
  const ts = useTranslations('students');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const editable = can('students:update');
  const form = useForm<Values>({ resolver: zodResolver(updateStudentSchema), defaultValues: toForm(student) });

  const save = useMutation({
    mutationFn: (values: Values) => api<StudentDetail>(`/students/${student.id}`, { method: 'PATCH', body: values }),
    onSuccess: (s) => {
      message.success(t('common.saved'));
      queryClient.setQueryData(['student', student.id], s);
      void queryClient.invalidateQueries({ queryKey: ['students'] });
      form.reset(toForm(s));
    },
    onError: (err) => setError(applyServerErrors(err, form.setError)),
  });

  const text = (name: Path<Values>, label: string, span = 8, required = false) => (
    <Col xs={24} md={span}>
      <Field control={form.control} name={name} label={label} required={required} render={(f) => <Input {...f} value={(f.value as string) ?? ''} />} />
    </Col>
  );

  const copyAddress = (checked: boolean) => {
    if (checked) form.setValue('permanentAddress', { ...form.getValues('presentAddress') }, { shouldDirty: true });
  };

  return (
    <Form layout="vertical" disabled={!editable} onFinish={form.handleSubmit((v) => { setError(undefined); save.mutate(v); })}>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Row gutter={16}>
        {text('studentCode', ts('studentId'), 8, true)}
        {text('name', ts('name'), 8, true)}
        {text('nameBn', ts('nameBn'))}
        <Col xs={12} md={4}>
          <Field control={form.control} name="gender" label={ts('gender')} required render={(f) => (
            <Select {...f} options={GENDERS.map((v) => ({ value: v, label: ts(`genders.${v}`) }))} />
          )} />
        </Col>
        <Col xs={12} md={4}>
          <Field control={form.control} name="religion" label={ts('religion')} required render={(f) => (
            <Select {...f} options={RELIGIONS.map((v) => ({ value: v, label: ts(`religions.${v}`) }))} />
          )} />
        </Col>
        <Col xs={12} md={4}>
          <Field control={form.control} name="dateOfBirth" label={ts('dateOfBirth')} render={(f) => (
            <DatePicker
              style={{ width: '100%' }}
              value={f.value ? dayjs(f.value as string) : null}
              onChange={(d) => f.onChange(d ? d.format('YYYY-MM-DD') : '')}
            />
          )} />
        </Col>
        <Col xs={12} md={4}>
          <Field control={form.control} name="bloodGroup" label={ts('bloodGroup')} render={(f) => (
            <Select {...f} allowClear value={f.value || undefined} onChange={(v) => f.onChange(v ?? '')} options={BLOOD_GROUPS.map((v) => ({ value: v, label: v }))} />
          )} />
        </Col>
        {text('birthRegNo', ts('birthRegNo'))}
        {text('mobile', ts('mobile'))}
        {text('email', ts('email'))}
      </Row>

      <Divider orientation="left" plain>{ts('guardianName')}</Divider>
      <Row gutter={16}>
        {text('fatherName', ts('fatherName'))}
        {text('motherName', ts('motherName'))}
        {text('guardianName', ts('guardianName'))}
        {text('guardianRelation', ts('guardianRelation'))}
        {text('guardianMobile', ts('guardianMobile'))}
      </Row>

      <Divider orientation="left" plain>{ts('presentAddress')}</Divider>
      <Row gutter={16}>{ADDRESS_KEYS.map((k) => text(`presentAddress.${k}`, ts(k), 6))}</Row>

      <Divider orientation="left" plain>{ts('permanentAddress')}</Divider>
      <Checkbox onChange={(e) => copyAddress(e.target.checked)} style={{ marginBottom: 12 }}>
        {ts('sameAsPresent')}
      </Checkbox>
      <Row gutter={16}>{ADDRESS_KEYS.map((k) => text(`permanentAddress.${k}`, ts(k), 6))}</Row>

      {editable && (
        <Button type="primary" htmlType="submit" loading={save.isPending}>
          {t('common.save')}
        </Button>
      )}
    </Form>
  );
}

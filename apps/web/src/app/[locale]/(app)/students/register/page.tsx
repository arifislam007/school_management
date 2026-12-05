'use client';

import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { zodResolver } from '@hookform/resolvers/zod';
import { GENDERS, RELIGIONS, registerStudentsSchema, type RegisterStudentsInput } from '@school/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Form, Input, InputNumber, Radio, Result, Row, Select, Space, Table, Typography } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Controller, useFieldArray, useForm, type FieldErrors } from 'react-hook-form';
import { PageHeader, RequirePermission } from '@/components/guard';
import { Link } from '@/i18n/routing';
import { CategorySelect, currentYearId, PlacementFields, useAcademicOptions, type PlacementValue } from '@/lib/academic';
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/form';

type FormValues = RegisterStudentsInput;
type RowKey = keyof FormValues['rows'][number];

const emptyRow = (roll?: number): FormValues['rows'][number] => ({
  studentCode: '',
  name: '',
  nameBn: '',
  mobile: '',
  roll: roll as number,
  registrationNo: '',
  fatherName: '',
  motherName: '',
  religion: 'ISLAM',
  gender: undefined as never,
});

interface Result {
  count: number;
  students: { id: string; studentCode: string; name: string; roll: number }[];
}

function RegisterContent() {
  const t = useTranslations();
  const ts = useTranslations('students');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const [placement, setPlacement] = useState<PlacementValue>({});
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<Result>();

  const form = useForm<FormValues>({
    resolver: zodResolver(registerStudentsSchema),
    defaultValues: { idMode: 'AUTO', rows: [emptyRow(1)] },
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'rows' });
  const idMode = form.watch('idMode');
  const errors = form.formState.errors;

  useEffect(() => {
    if (opts && !placement.academicYearId) setPlacement((p) => ({ ...p, academicYearId: currentYearId(opts) }));
  }, [opts, placement.academicYearId]);

  // Keep the placement in the form so it is validated and submitted with the rows.
  useEffect(() => {
    form.setValue('academicYearId', placement.academicYearId as string);
    form.setValue('sectionId', placement.sectionId as string);
    form.setValue('groupId', placement.groupId ?? null);
    form.setValue('categoryId', placement.categoryId ?? null);
  }, [placement, form]);

  const nextRoll = () => {
    const rolls = form.getValues('rows').map((r) => Number(r.roll)).filter((n) => n > 0);
    return rolls.length ? Math.max(...rolls) + 1 : 1;
  };
  const addRows = (n: number) => {
    const start = nextRoll();
    append(Array.from({ length: n }, (_, i) => emptyRow(start + i)));
  };

  const onSubmit = form.handleSubmit(async (values) => {
    setError(undefined);
    try {
      const res = await api<Result>('/students/register', { method: 'POST', body: values });
      message.success(ts('registered', { count: res.count }));
      void queryClient.invalidateQueries({ queryKey: ['students'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setResult(res);
    } catch (err) {
      setError(applyServerErrors(err, form.setError));
    }
  }, () => setError(ts('fixRows')));

  /** Every row problem in words, so nobody has to hover over red boxes to find out. */
  const rowProblems = ((errors.rows as FieldErrors<FormValues['rows'][number]>[] | undefined) ?? [])
    .flatMap((row, i) =>
      row
        ? Object.entries(row)
            .filter(([, e]) => e && typeof e === 'object' && 'message' in e && e.message)
            .map(([key, e]) => `${ts('rowNo')} ${i + 1} · ${ts(key === 'studentCode' ? 'studentId' : (key as never))}: ${(e as { message: string }).message}`)
        : [],
    );

  const rowError = (i: number, key: RowKey) =>
    (errors.rows as FieldErrors<FormValues['rows'][number]>[] | undefined)?.[i]?.[key]?.message as string | undefined;

  const cell = (i: number, key: RowKey, render: (field: { value: unknown; onChange: (v: unknown) => void }, status?: 'error') => React.ReactNode) => (
    <Controller
      control={form.control}
      name={`rows.${i}.${key}` as const}
      render={({ field }) => {
        const msg = rowError(i, key);
        return (
          <div>
            {render(field as never, msg ? 'error' : undefined)}
            {msg && <Typography.Text type="danger" style={{ display: 'block', fontSize: 12, lineHeight: 1.3, marginTop: 2 }}>{msg}</Typography.Text>}
          </div>
        );
      }}
    />
  );

  if (result) {
    return (
      <Card>
        <Result
          status="success"
          title={ts('registered', { count: result.count })}
          extra={
            <Space>
              <Button
                type="primary"
                onClick={() => {
                  setResult(undefined);
                  form.reset({ idMode, rows: [emptyRow(nextRoll())] });
                }}
              >
                {ts('register')}
              </Button>
              <Link href="/students">
                <Button>{t('menu.student_list')}</Button>
              </Link>
            </Space>
          }
        />
        <Table
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={result.students}
          columns={[
            { title: ts('studentId'), dataIndex: 'studentCode' },
            { title: ts('name'), dataIndex: 'name' },
            { title: ts('roll'), dataIndex: 'roll' },
          ]}
        />
      </Card>
    );
  }

  const placementErrors = {
    academicYearId: errors.academicYearId?.message,
    sectionId: errors.sectionId?.message,
    groupId: errors.groupId?.message,
  };

  return (
    <>
      <PageHeader title={ts('register')} />
      <Card style={{ marginBottom: 16 }}>
        <Form layout="vertical">
          <Row gutter={16}>
            <PlacementFields value={placement} onChange={setPlacement} errors={placementErrors} span={4} />
          </Row>
          <Form.Item label={ts('idMode')} help={idMode === 'AUTO' ? ts('idAutoHelp') : undefined} style={{ marginBottom: 0 }}>
            <Controller
              control={form.control}
              name="idMode"
              render={({ field }) => (
                <Radio.Group {...field} optionType="button" buttonStyle="solid">
                  <Radio value="AUTO">{ts('idAuto')}</Radio>
                  <Radio value="CUSTOM">{ts('idCustom')}</Radio>
                </Radio.Group>
              )}
            />
          </Form.Item>
        </Form>
      </Card>

      <Card>
        {error && (
          <Alert
            type="error"
            showIcon
            message={error}
            description={rowProblems.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{rowProblems.map((p) => <li key={p}>{p}</li>)}</ul>}
            style={{ marginBottom: 16 }}
          />
        )}
        {errors.rows?.message && <Alert type="error" showIcon message={errors.rows.message} style={{ marginBottom: 16 }} />}
        <Table
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={fields.map((f, index) => ({ id: f.id, index }))}
          scroll={{ x: 1500 }}
          columns={[
            { title: '#', width: 44, render: (_, r) => r.index + 1 },
            ...(idMode === 'CUSTOM'
              ? [{ title: `${ts('studentId')} *`, width: 130, render: (_: unknown, r: { index: number }) => cell(r.index, 'studentCode', (f, s) => <Input {...f} value={f.value as string} status={s} />) }]
              : []),
            { title: `${ts('name')} *`, width: 200, render: (_, r) => cell(r.index, 'name', (f, s) => <Input {...f} value={f.value as string} status={s} />) },
            { title: ts('nameBn'), width: 180, render: (_, r) => cell(r.index, 'nameBn', (f, s) => <Input {...f} value={f.value as string} status={s} />) },
            { title: ts('mobile'), width: 140, render: (_, r) => cell(r.index, 'mobile', (f, s) => <Input {...f} value={f.value as string} status={s} placeholder="01XXXXXXXXX" />) },
            { title: `${ts('roll')} *`, width: 90, render: (_, r) => cell(r.index, 'roll', (f, s) => <InputNumber {...f} value={f.value as number} min={1} status={s} style={{ width: '100%' }} />) },
            { title: ts('registrationNo'), width: 140, render: (_, r) => cell(r.index, 'registrationNo', (f, s) => <Input {...f} value={f.value as string} status={s} />) },
            { title: ts('fatherName'), width: 170, render: (_, r) => cell(r.index, 'fatherName', (f, s) => <Input {...f} value={f.value as string} status={s} />) },
            { title: ts('motherName'), width: 170, render: (_, r) => cell(r.index, 'motherName', (f, s) => <Input {...f} value={f.value as string} status={s} />) },
            {
              title: `${ts('religion')} *`,
              width: 130,
              render: (_, r) =>
                cell(r.index, 'religion', (f, s) => (
                  <Select {...f} value={f.value as string} status={s} style={{ width: '100%' }} options={RELIGIONS.map((v) => ({ value: v, label: ts(`religions.${v}`) }))} />
                )),
            },
            {
              title: `${ts('gender')} *`,
              width: 110,
              render: (_, r) =>
                cell(r.index, 'gender', (f, s) => (
                  <Select {...f} value={f.value as string} status={s} style={{ width: '100%' }} options={GENDERS.map((v) => ({ value: v, label: ts(`genders.${v}`) }))} />
                )),
            },
            {
              title: ts('categoryRow'),
              width: 190,
              render: (_, r) =>
                cell(r.index, 'categoryId', (f) => (
                  <CategorySelect value={f.value as string | null} onChange={(v) => f.onChange(v ?? undefined)} placeholder={ts('sameAsAbove')} />
                )),
            },
            {
              key: 'remove',
              width: 50,
              fixed: 'right',
              render: (_, r) => <Button size="small" danger icon={<DeleteOutlined />} disabled={fields.length === 1} onClick={() => remove(r.index)} />,
            },
          ]}
        />
        <Space wrap style={{ marginTop: 16, width: '100%', justifyContent: 'space-between' }}>
          <Space>
            <Button icon={<PlusOutlined />} onClick={() => addRows(1)}>
              {ts('addRow')}
            </Button>
            <Button onClick={() => addRows(5)}>{ts('addRows5')}</Button>
            <Typography.Text type="secondary">{ts('total', { count: fields.length })}</Typography.Text>
          </Space>
          <Button type="primary" size="large" loading={form.formState.isSubmitting} onClick={onSubmit}>
            {ts('submitRegister')}
          </Button>
        </Space>
      </Card>
    </>
  );
}

export default function RegisterPage() {
  return (
    <RequirePermission permission="students:create">
      <RegisterContent />
    </RequirePermission>
  );
}

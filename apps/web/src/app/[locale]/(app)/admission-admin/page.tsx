'use client';

import { CheckOutlined, CloseOutlined, DeleteOutlined, DollarOutlined, EditOutlined, FileExcelOutlined, LinkOutlined, PlusOutlined } from '@ant-design/icons';
import { APPLICATION_STATUSES, applicationUpdateSchema, approveSchema, circularSchema, type Paginated } from '@school/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Avatar, Button, Card, Col, DatePicker, Descriptions, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Row, Select, Space, Statistic, Switch, Table, Tabs, Tag, Typography,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { Link } from '@/i18n/routing';
import { currentYearId, useAcademicOptions, useLocalName } from '@/lib/academic';
import { api, apiBlob, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useJobStartedNotice } from '@/lib/jobs';
import { STATUS_COLORS, type ApplicationStatus } from '../../admission/shared';

interface Circular { id: string; academicYearId: string; title: string; classIds: string[]; fee: number; opensAt: string; closesAt: string; isOpen: boolean; instructions: string | null; applications: number }
interface ApplicationRow {
  id: string; applicationNo: string; circularId: string; name: string; nameBn: string | null; gender: string; dateOfBirth: string; mobile: string;
  classId: string; class: string; group: string; shift: string; status: ApplicationStatus; fee: number; paidAt: string | null; hasPhoto: boolean; createdAt: string;
}
interface Payment { id: string; provider: string; amount: number; status: string; tranId: string; providerRef: string | null; note: string | null; createdAt: string; verifiedAt: string | null }
interface ApplicationDetail extends ApplicationRow {
  religion: string; birthRegNo: string | null; email: string | null; fatherName: string; motherName: string; guardianName: string | null; guardianMobile: string | null;
  presentAddress: Record<string, string> | null; permanentAddress: Record<string, string> | null; previousSchool: string | null; previousClass: string | null; previousResult: string | null;
  groupId: string | null; decisionNote: string | null; student: { id: string; studentCode: string } | null; payments: Payment[];
}
interface Report {
  statuses: Partial<Record<ApplicationStatus, number>>; total: number;
  classes: ({ classId: string; class: string; total: number } & Partial<Record<ApplicationStatus, number>>)[];
  collected: { provider: string; count: number; amount: number }[]; collectedTotal: number;
}

const addressText = (a?: Record<string, string> | null) => (a ? [a.village, a.postOffice, a.upazila, a.district].filter(Boolean).join(', ') : '');

/** Applicant photo, fetched with the access token. */
function ApplicantPhoto({ id, hasPhoto }: { id: string; hasPhoto: boolean }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!hasPhoto) return;
    let objectUrl: string | undefined;
    apiBlob(`/admission/applications/${id}/photo`).then((b) => setUrl((objectUrl = URL.createObjectURL(b)))).catch(() => setUrl(undefined));
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, hasPhoto]);
  return <Avatar shape="square" size={96} src={url}>{hasPhoto ? '' : '—'}</Avatar>;
}

// =================================================================== applications

function Applications({ circulars }: { circulars: Circular[] }) {
  const t = useTranslations('admission');
  const tc = useTranslations('common');
  const { can } = useAuth();
  const { message } = App.useApp();
  const notifyJob = useJobStartedNotice();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const name = useLocalName();
  const [q, setQ] = useState<{ page: number; pageSize: number; search?: string; circularId?: string; classId?: string; status?: string; from?: string; to?: string }>({ page: 1, pageSize: 20 });
  const [openId, setOpenId] = useState<string>();
  const [dialog, setDialog] = useState<'approve' | 'reject' | 'cash' | 'edit'>();
  const [dialogError, setDialogError] = useState<string>();
  const [form] = Form.useForm();

  const list = useQuery({ queryKey: ['admission-apps', q], queryFn: () => api<Paginated<ApplicationRow>>('/admission/applications', { query: q }), placeholderData: keepPreviousData });
  const detail = useQuery({ queryKey: ['admission-app', openId], queryFn: () => api<ApplicationDetail>(`/admission/applications/${openId}`), enabled: Boolean(openId) });
  const d = detail.data;
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['admission-apps'] });
    void queryClient.invalidateQueries({ queryKey: ['admission-app'] });
    void queryClient.invalidateQueries({ queryKey: ['admission-report'] });
    void queryClient.invalidateQueries({ queryKey: ['admission-circulars'] });
  };
  const exportJob = useMutation({
    mutationFn: () => api('/admission/applications/export', { method: 'POST', body: { ...q, page: undefined, pageSize: undefined } }),
    onSuccess: () => notifyJob(),
    onError: (e) => message.error((e as Error).message),
  });

  const openDialog = (kind: NonNullable<typeof dialog>) => {
    setDialogError(undefined);
    form.resetFields();
    if (kind === 'approve' && d) form.setFieldsValue({ groupId: d.groupId ?? undefined });
    if (kind === 'edit' && d) form.setFieldsValue({ name: d.name, nameBn: d.nameBn, mobile: d.mobile, fatherName: d.fatherName, motherName: d.motherName, dateOfBirth: dayjs(d.dateOfBirth), birthRegNo: d.birthRegNo, guardianMobile: d.guardianMobile, previousSchool: d.previousSchool });
    setDialog(kind);
  };

  const runDialog = async () => {
    if (!d || !dialog) return;
    const v = form.getFieldsValue(true);
    try {
      if (dialog === 'approve') {
        const parsed = approveSchema.safeParse(v);
        if (!parsed.success) return void form.setFields(parsed.error.issues.map((i) => ({ name: String(i.path[0]), errors: [i.message] })));
        const r = await api<{ studentCode: string }>(`/admission/applications/${d.id}/approve`, { method: 'POST', body: parsed.data });
        message.success(t('approvedAs', { code: r.studentCode }));
      } else if (dialog === 'reject') {
        await api(`/admission/applications/${d.id}/reject`, { method: 'POST', body: { note: v.note ?? '' } });
        message.success(t('rejected'));
      } else if (dialog === 'cash') {
        await api(`/admission/applications/${d.id}/cash-payment`, { method: 'POST', body: { note: v.note } });
        message.success(t('cashRecorded'));
      } else {
        const body = { ...v, dateOfBirth: v.dateOfBirth ? dayjs(v.dateOfBirth).format('YYYY-MM-DD') : undefined };
        const parsed = applicationUpdateSchema.safeParse(body);
        if (!parsed.success) return void form.setFields(parsed.error.issues.map((i) => ({ name: String(i.path[0]), errors: [i.message] })));
        await api(`/admission/applications/${d.id}`, { method: 'PATCH', body });
        message.success(tc('saved'));
      }
      setDialog(undefined);
      refresh();
    } catch (e) {
      if (e instanceof ApiError && e.errors) form.setFields(Object.entries(e.errors).map(([n, errors]) => ({ name: n, errors })));
      setDialogError((e as Error).message);
    }
  };

  const canApprove = d && can('admission:approve') && (d.status === 'PAID' || (d.status === 'SUBMITTED' && d.fee === 0));
  const sections = opts?.sections.filter((s) => s.classId === d?.classId) ?? [];

  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <Input.Search allowClear placeholder={t('searchPlaceholder')} style={{ width: 240 }} onSearch={(search) => setQ({ ...q, search, page: 1 })} />
        <Select allowClear placeholder={t('circular')} style={{ width: 220 }} value={q.circularId} onChange={(circularId) => setQ({ ...q, circularId, page: 1 })} options={circulars.map((c) => ({ value: c.id, label: c.title }))} />
        <Select allowClear placeholder={t('classLabel')} style={{ width: 140 }} value={q.classId} onChange={(classId) => setQ({ ...q, classId, page: 1 })} options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} />
        <Select allowClear placeholder={t('statusLabel')} style={{ width: 140 }} value={q.status} onChange={(status) => setQ({ ...q, status, page: 1 })} options={APPLICATION_STATUSES.map((s) => ({ value: s, label: t(`statuses.${s}`) }))} />
        <DatePicker.RangePicker onChange={(r) => setQ({ ...q, from: r?.[0]?.format('YYYY-MM-DD'), to: r?.[1]?.format('YYYY-MM-DD'), page: 1 })} />
        {can('admission:export') && <Button icon={<FileExcelOutlined />} loading={exportJob.isPending} onClick={() => exportJob.mutate()}>{t('export')}</Button>}
      </Space>
      <Table<ApplicationRow>
        rowKey="id"
        loading={list.isFetching}
        dataSource={list.data?.items}
        scroll={{ x: 900 }}
        onRow={(r) => ({ onClick: () => setOpenId(r.id), style: { cursor: 'pointer' } })}
        pagination={{ current: q.page, pageSize: q.pageSize, total: list.data?.total, onChange: (page, pageSize) => setQ({ ...q, page, pageSize }) }}
        columns={[
          { title: t('applicationNo'), dataIndex: 'applicationNo', width: 120 },
          { title: t('applicant'), dataIndex: 'name' },
          { title: t('classLabel'), dataIndex: 'class', width: 110, render: (v, r) => [v, r.group].filter(Boolean).join(' · ') },
          { title: t('mobile'), dataIndex: 'mobile', width: 130 },
          { title: t('fee'), dataIndex: 'fee', width: 80 },
          { title: t('statusLabel'), dataIndex: 'status', width: 110, render: (s: ApplicationStatus) => <Tag color={STATUS_COLORS[s]}>{t(`statuses.${s}`)}</Tag> },
          { title: t('submittedAt'), dataIndex: 'createdAt', width: 140, render: (v) => dayjs(v).format('DD MMM YYYY HH:mm') },
        ]}
      />

      <Drawer open={Boolean(openId)} width={640} onClose={() => setOpenId(undefined)} title={d ? `${d.applicationNo} · ${d.name}` : ''} loading={detail.isLoading}>
        {d && (
          <>
            <Space align="start" size="large" style={{ marginBottom: 16 }}>
              <ApplicantPhoto id={d.id} hasPhoto={d.hasPhoto} />
              <Space direction="vertical">
                <Tag color={STATUS_COLORS[d.status]}>{t(`statuses.${d.status}`)}</Tag>
                {d.student && <Link href={`/students/${d.student.id}`}>{t('studentId')}: {d.student.studentCode}</Link>}
                {d.decisionNote && <Typography.Text type="secondary">{d.decisionNote}</Typography.Text>}
              </Space>
            </Space>
            <Space wrap style={{ marginBottom: 16 }}>
              {canApprove && <Button type="primary" icon={<CheckOutlined />} onClick={() => openDialog('approve')}>{t('approve')}</Button>}
              {can('admission:update') && d.status === 'SUBMITTED' && d.fee > 0 && <Button icon={<DollarOutlined />} onClick={() => openDialog('cash')}>{t('cashPayment')}</Button>}
              {can('admission:approve') && ['SUBMITTED', 'PAID'].includes(d.status) && <Button danger icon={<CloseOutlined />} onClick={() => openDialog('reject')}>{t('reject')}</Button>}
              {can('admission:update') && ['SUBMITTED', 'PAID', 'REJECTED'].includes(d.status) && <Button icon={<EditOutlined />} onClick={() => openDialog('edit')}>{tc('edit')}</Button>}
            </Space>
            <Descriptions bordered size="small" column={1}>
              <Descriptions.Item label={t('classLabel')}>{[d.class, d.group, d.shift].filter(Boolean).join(' · ')}</Descriptions.Item>
              <Descriptions.Item label={t('nameEn')}>{d.name}{d.nameBn ? ` (${d.nameBn})` : ''}</Descriptions.Item>
              <Descriptions.Item label={t('dob')}>{dayjs(d.dateOfBirth).format('DD MMM YYYY')} · {d.gender} · {d.religion}</Descriptions.Item>
              <Descriptions.Item label={t('birthRegNo')}>{d.birthRegNo}</Descriptions.Item>
              <Descriptions.Item label={t('mobile')}>{d.mobile}{d.email ? ` · ${d.email}` : ''}</Descriptions.Item>
              <Descriptions.Item label={t('parents')}>{d.fatherName} / {d.motherName}</Descriptions.Item>
              <Descriptions.Item label={t('guardian')}>{[d.guardianName, d.guardianMobile].filter(Boolean).join(' · ')}</Descriptions.Item>
              <Descriptions.Item label={t('presentAddress')}>{addressText(d.presentAddress)}</Descriptions.Item>
              <Descriptions.Item label={t('permanentAddress')}>{addressText(d.permanentAddress)}</Descriptions.Item>
              <Descriptions.Item label={t('previousSchool')}>{[d.previousSchool, d.previousClass, d.previousResult].filter(Boolean).join(' · ')}</Descriptions.Item>
              <Descriptions.Item label={t('fee')}>{d.fee} ৳</Descriptions.Item>
            </Descriptions>
            <Typography.Title level={5} style={{ marginTop: 24 }}>{t('payments')}</Typography.Title>
            <Table<Payment>
              size="small"
              rowKey="id"
              pagination={false}
              dataSource={d.payments}
              columns={[
                { title: t('method'), dataIndex: 'provider', render: (p) => t(`providers.${p}`) },
                { title: t('amount'), dataIndex: 'amount' },
                { title: t('statusLabel'), dataIndex: 'status', render: (s) => <Tag color={s === 'PAID' ? 'green' : s === 'FAILED' ? 'red' : 'default'}>{s}</Tag> },
                { title: t('transaction'), dataIndex: 'tranId', ellipsis: true },
                { title: t('date'), dataIndex: 'createdAt', render: (v) => dayjs(v).format('DD MMM HH:mm') },
              ]}
            />
          </>
        )}
      </Drawer>

      <Modal open={Boolean(dialog)} title={dialog ? t(`dialog.${dialog}`) : ''} onCancel={() => setDialog(undefined)} onOk={runDialog} okText={tc('save')} cancelText={tc('cancel')} destroyOnClose>
        {dialogError && <Alert type="error" showIcon message={dialogError} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" preserve={false}>
          {dialog === 'approve' && (
            <>
              <Alert type="info" showIcon message={t('approveHelp')} style={{ marginBottom: 16 }} />
              <Form.Item name="sectionId" label={t('section')} required><Select options={sections.map((s) => ({ value: s.id, label: s.label }))} /></Form.Item>
              <Form.Item name="groupId" label={t('group')}><Select allowClear options={opts?.groups.map((g) => ({ value: g.id, label: name(g) }))} /></Form.Item>
              <Row gutter={12}>
                <Col span={12}><Form.Item name="roll" label={t('roll')} required><InputNumber min={1} max={9999} style={{ width: '100%' }} /></Form.Item></Col>
                <Col span={12}><Form.Item name="studentCode" label={t('studentIdOptional')}><Input maxLength={30} /></Form.Item></Col>
              </Row>
              <Form.Item name="note" label={t('note')}><Input maxLength={300} /></Form.Item>
            </>
          )}
          {dialog === 'reject' && <Form.Item name="note" label={t('rejectReason')} required><Input.TextArea rows={3} maxLength={300} /></Form.Item>}
          {dialog === 'cash' && (
            <>
              <Alert type="info" showIcon message={t('cashHelp', { fee: d?.fee ?? 0 })} style={{ marginBottom: 16 }} />
              <Form.Item name="note" label={t('note')}><Input maxLength={300} placeholder={t('receiptPlaceholder')} /></Form.Item>
            </>
          )}
          {dialog === 'edit' && (
            <Row gutter={12}>
              <Col span={12}><Form.Item name="name" label={t('nameEn')}><Input maxLength={150} /></Form.Item></Col>
              <Col span={12}><Form.Item name="nameBn" label={t('nameBn')}><Input maxLength={150} /></Form.Item></Col>
              <Col span={12}><Form.Item name="dateOfBirth" label={t('dob')}><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
              <Col span={12}><Form.Item name="birthRegNo" label={t('birthRegNo')}><Input maxLength={20} /></Form.Item></Col>
              <Col span={12}><Form.Item name="mobile" label={t('mobile')}><Input maxLength={14} /></Form.Item></Col>
              <Col span={12}><Form.Item name="guardianMobile" label={t('guardianMobile')}><Input maxLength={14} /></Form.Item></Col>
              <Col span={12}><Form.Item name="fatherName" label={t('fatherName')}><Input maxLength={150} /></Form.Item></Col>
              <Col span={12}><Form.Item name="motherName" label={t('motherName')}><Input maxLength={150} /></Form.Item></Col>
              <Col span={24}><Form.Item name="previousSchool" label={t('previousSchool')}><Input maxLength={200} /></Form.Item></Col>
            </Row>
          )}
        </Form>
      </Modal>
    </>
  );
}

// =================================================================== circulars

function Circulars({ circulars, loading }: { circulars: Circular[]; loading: boolean }) {
  const t = useTranslations('admission');
  const tc = useTranslations('common');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const name = useLocalName();
  const [edit, setEdit] = useState<Partial<Circular> | null>(null);
  const [error, setError] = useState<string>();
  const [form] = Form.useForm();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admission-circulars'] });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/admission/circulars/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      message.success(tc('deleted'));
      refresh();
    },
    onError: (e) => message.error((e as Error).message),
  });

  const save = async () => {
    const v = form.getFieldsValue(true);
    const range = v.dates as [Dayjs, Dayjs] | undefined;
    const body = { ...v, dates: undefined, opensAt: range?.[0]?.format('YYYY-MM-DD') ?? '', closesAt: range?.[1]?.format('YYYY-MM-DD') ?? '', classIds: v.classIds ?? [] };
    const parsed = circularSchema.safeParse(body);
    if (!parsed.success) {
      form.setFields(parsed.error.issues.map((i) => ({ name: ['opensAt', 'closesAt'].includes(String(i.path[0])) ? 'dates' : String(i.path[0]), errors: [i.message] })));
      return;
    }
    try {
      await (edit?.id ? api(`/admission/circulars/${edit.id}`, { method: 'PATCH', body: parsed.data }) : api('/admission/circulars', { method: 'POST', body: parsed.data }));
      message.success(tc('saved'));
      setEdit(null);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const className = (id: string) => name(opts?.classes.find((c) => c.id === id));
  const publicLink = typeof window === 'undefined' ? '' : `${window.location.origin}/bn/admission`;

  return (
    <>
      <Space style={{ marginBottom: 16 }} wrap>
        {can('admission:update') && <Button type="primary" icon={<PlusOutlined />} onClick={() => { setError(undefined); setEdit({}); }}>{t('addCircular')}</Button>}
        <Typography.Text copyable={{ text: publicLink }}><LinkOutlined /> {t('publicLink')}: {publicLink}</Typography.Text>
      </Space>
      <Table<Circular>
        rowKey="id"
        loading={loading}
        dataSource={circulars}
        scroll={{ x: 800 }}
        pagination={false}
        columns={[
          { title: t('circularTitle'), dataIndex: 'title' },
          { title: t('classes'), dataIndex: 'classIds', render: (ids: string[]) => ids.map(className).join(', ') },
          { title: t('fee'), dataIndex: 'fee', width: 80 },
          { title: t('dates'), width: 200, render: (_, c) => `${dayjs(c.opensAt).format('DD MMM')} – ${dayjs(c.closesAt).format('DD MMM YYYY')}` },
          { title: t('applications'), dataIndex: 'applications', width: 110 },
          { title: '', dataIndex: 'isOpen', width: 90, render: (v) => (v ? <Tag color="green">{t('open')}</Tag> : <Tag>{t('closed')}</Tag>) },
          {
            key: 'a',
            width: 100,
            render: (_, c) =>
              can('admission:update') && (
                <Space>
                  <Button size="small" icon={<EditOutlined />} onClick={() => { setError(undefined); setEdit(c); }} />
                  <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate(c.id)}>
                    <Button size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                </Space>
              ),
          },
        ]}
      />
      <Modal
        open={Boolean(edit)}
        width={680}
        title={edit?.id ? t('editCircular') : t('addCircular')}
        onCancel={() => setEdit(null)}
        onOk={save}
        okText={tc('save')}
        cancelText={tc('cancel')}
        destroyOnClose
        afterOpenChange={(o) => {
          if (!o) return;
          form.resetFields();
          form.setFieldsValue({
            academicYearId: currentYearId(opts),
            isOpen: true,
            fee: 0,
            ...edit,
            dates: edit?.opensAt ? [dayjs(edit.opensAt), dayjs(edit.closesAt)] : [dayjs(), dayjs().add(30, 'day')],
          });
        }}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item name="title" label={t('circularTitle')} required><Input maxLength={150} /></Form.Item>
          <Row gutter={12}>
            <Col xs={24} md={8}><Form.Item name="academicYearId" label={t('year')} required><Select options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} /></Form.Item></Col>
            <Col xs={24} md={16}><Form.Item name="classIds" label={t('classes')} required><Select mode="multiple" options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} /></Form.Item></Col>
            <Col xs={12} md={8}><Form.Item name="fee" label={t('fee')} required><InputNumber min={0} max={100000} style={{ width: '100%' }} addonAfter="৳" /></Form.Item></Col>
            <Col xs={24} md={12}><Form.Item name="dates" label={t('dates')} required><DatePicker.RangePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col xs={12} md={4}><Form.Item name="isOpen" label={t('open')} valuePropName="checked"><Switch /></Form.Item></Col>
          </Row>
          <Form.Item name="instructions" label={t('instructions')}><Input.TextArea rows={4} maxLength={5000} /></Form.Item>
        </Form>
      </Modal>
    </>
  );
}

// =================================================================== report

function ReportTab({ circulars }: { circulars: Circular[] }) {
  const t = useTranslations('admission');
  const [q, setQ] = useState<{ circularId?: string; from?: string; to?: string }>({});
  const { data, isFetching } = useQuery({ queryKey: ['admission-report', q], queryFn: () => api<Report>('/admission/report', { query: q }) });
  return (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <Select allowClear placeholder={t('circular')} style={{ width: 240 }} value={q.circularId} onChange={(circularId) => setQ({ ...q, circularId })} options={circulars.map((c) => ({ value: c.id, label: c.title }))} />
        <DatePicker.RangePicker onChange={(r) => setQ({ ...q, from: r?.[0]?.format('YYYY-MM-DD'), to: r?.[1]?.format('YYYY-MM-DD') })} />
      </Space>
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={12} md={4}><Card size="small"><Statistic title={t('totalApplications')} value={data?.total ?? 0} loading={isFetching} /></Card></Col>
        {APPLICATION_STATUSES.map((s) => (
          <Col xs={12} md={4} key={s}><Card size="small"><Statistic title={t(`statuses.${s}`)} value={data?.statuses[s] ?? 0} loading={isFetching} /></Card></Col>
        ))}
      </Row>
      <Row gutter={16}>
        <Col xs={24} lg={14}>
          <Table
            size="small"
            rowKey="classId"
            loading={isFetching}
            pagination={false}
            dataSource={data?.classes}
            columns={[
              { title: t('classLabel'), dataIndex: 'class' },
              ...APPLICATION_STATUSES.map((s) => ({ title: t(`statuses.${s}`), dataIndex: s, render: (v?: number) => v ?? 0 })),
              { title: t('total'), dataIndex: 'total' },
            ]}
          />
        </Col>
        <Col xs={24} lg={10}>
          <Card size="small" title={t('collected')}>
            <Table
              size="small"
              rowKey="provider"
              pagination={false}
              dataSource={data?.collected}
              columns={[
                { title: t('method'), dataIndex: 'provider', render: (p) => t(`providers.${p}`) },
                { title: t('count'), dataIndex: 'count' },
                { title: t('amount'), dataIndex: 'amount' },
              ]}
              summary={() => (
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} colSpan={2}><b>{t('total')}</b></Table.Summary.Cell>
                  <Table.Summary.Cell index={1}><b>{data?.collectedTotal ?? 0} ৳</b></Table.Summary.Cell>
                </Table.Summary.Row>
              )}
            />
          </Card>
        </Col>
      </Row>
    </>
  );
}

function AdmissionAdmin() {
  const t = useTranslations('admission');
  const circulars = useQuery({ queryKey: ['admission-circulars'], queryFn: () => api<Circular[]>('/admission/circulars') });
  const list = circulars.data ?? [];
  return (
    <>
      <PageHeader title={t('adminTitle')} />
      <Card>
        <Tabs
          items={[
            { key: 'apps', label: t('applications'), children: <Applications circulars={list} /> },
            { key: 'circulars', label: t('circulars'), children: <Circulars circulars={list} loading={circulars.isLoading} /> },
            { key: 'report', label: t('report'), children: <ReportTab circulars={list} /> },
          ]}
        />
      </Card>
    </>
  );
}

export default function AdmissionAdminPage() {
  return (
    <RequirePermission permission="admission:view">
      <AdmissionAdmin />
    </RequirePermission>
  );
}

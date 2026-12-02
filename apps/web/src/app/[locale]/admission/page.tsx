'use client';

import { CheckCircleOutlined, UploadOutlined } from '@ant-design/icons';
import { applicationSchema, GENDERS, RELIGIONS } from '@school/shared';
import { useQuery } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, DatePicker, Descriptions, Empty, Form, Input, Radio, Result, Row, Select, Space, Steps, Typography, Upload } from 'antd';
import dayjs from 'dayjs';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { PaySection, PublicShell, rememberKey } from './shared';

interface Named { id: string; name: string; nameBn?: string | null }
interface PublicCircular { id: string; title: string; fee: number; opensAt: string; closesAt: string; instructions: string | null; classes: Named[] }
interface PublicAdmission { circulars: PublicCircular[]; groups: Named[]; shifts: Named[] }
interface Submitted { applicationNo: string; accessKey: string; fee: number }

const STEP_FIELDS: string[][] = [
  ['classId', 'groupId', 'shiftId', 'name', 'nameBn', 'gender', 'religion', 'dateOfBirth', 'birthRegNo', 'mobile', 'email'],
  ['fatherName', 'motherName', 'guardianName', 'guardianMobile', 'presentAddress', 'permanentAddress'],
  ['previousSchool', 'previousClass', 'previousResult'],
];

export default function PublicAdmissionPage() {
  const t = useTranslations('admission');
  const ts = useTranslations('students');
  const locale = useLocale();
  const local = (o?: Named) => (o ? (locale === 'bn' && o.nameBn) || o.name : '');
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [circularId, setCircularId] = useState<string>();
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Submitted>();
  const [photoOk, setPhotoOk] = useState(false);

  const { data, isLoading } = useQuery({ queryKey: ['public-admission'], queryFn: () => api<PublicAdmission>('/public/admission') });
  const circular = data?.circulars.find((c) => c.id === circularId);

  const values = () => {
    const v = form.getFieldsValue(true);
    return { ...v, circularId, dateOfBirth: v.dateOfBirth ? dayjs(v.dateOfBirth).format('YYYY-MM-DD') : '', website: v.website ?? '' };
  };

  /** Validates with the shared schema and shows errors on the current step's fields. */
  const checkStep = (all: boolean) => {
    const parsed = applicationSchema.safeParse(values());
    if (parsed.success) return true;
    const fields = all ? STEP_FIELDS.flat() : STEP_FIELDS[step]!;
    const issues = parsed.error.issues.filter((i) => fields.includes(String(i.path[0])));
    form.setFields(issues.map((i) => ({ name: i.path.map(String), errors: [i.message] })));
    return all ? false : issues.length === 0;
  };

  const next = () => {
    if (checkStep(false)) setStep(step + 1);
  };

  const submit = async () => {
    setError(undefined);
    if (!checkStep(true)) {
      setError(t('fixErrors'));
      return;
    }
    setBusy(true);
    try {
      const r = await api<Submitted>('/public/admission/apply', { method: 'POST', body: values() });
      rememberKey(r.applicationNo, r.accessKey);
      setDone(r);
      window.scrollTo({ top: 0 });
    } catch (e) {
      if (e instanceof ApiError && e.errors) form.setFields(Object.entries(e.errors).map(([n, errors]) => ({ name: n.split('.'), errors })));
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const uploadPhoto = async (file: File) => {
    if (!done) return false;
    const fd = new FormData();
    fd.append('applicationNo', done.applicationNo);
    fd.append('accessKey', done.accessKey);
    fd.append('file', file);
    try {
      await api('/public/admission/photo', { method: 'POST', body: fd });
      setPhotoOk(true);
      message.success(t('photoSaved'));
    } catch (e) {
      message.error((e as Error).message);
    }
    return false;
  };

  // ------------------------------------------------------------ after submit
  if (done) {
    return (
      <PublicShell title={t('title')}>
        <Card>
          <Result
            status="success"
            icon={<CheckCircleOutlined />}
            title={t('submitted')}
            subTitle={t('submittedHelp')}
          />
          <Descriptions bordered column={1} size="middle" style={{ marginBottom: 16 }}>
            <Descriptions.Item label={t('applicationNo')}><Typography.Text strong copyable style={{ fontSize: 18 }}>{done.applicationNo}</Typography.Text></Descriptions.Item>
            <Descriptions.Item label={t('accessKey')}><Typography.Text code copyable>{done.accessKey}</Typography.Text></Descriptions.Item>
            <Descriptions.Item label={t('fee')}>{done.fee} ৳</Descriptions.Item>
          </Descriptions>
          <Alert type="warning" showIcon message={t('keepKey')} style={{ marginBottom: 24 }} />
          <Space direction="vertical" size="large" style={{ width: '100%' }}>
            <Space direction="vertical">
              <Typography.Text strong>{t('photoStep')}</Typography.Text>
              <Upload accept="image/jpeg,image/png,image/webp" showUploadList={false} beforeUpload={uploadPhoto}>
                <Button icon={<UploadOutlined />}>{photoOk ? t('photoChange') : t('photoUpload')}</Button>
              </Upload>
              <Typography.Text type="secondary">{ts('photoHelp')}</Typography.Text>
            </Space>
            {done.fee > 0 && <PaySection applicationNo={done.applicationNo} fee={done.fee} initialKey={done.accessKey} />}
          </Space>
        </Card>
      </PublicShell>
    );
  }

  // ------------------------------------------------------------ choose a circular
  if (!circular) {
    return (
      <PublicShell title={t('title')}>
        <Card loading={isLoading}>
          {data && !data.circulars.length && <Empty description={t('noneOpen')} />}
          <Space direction="vertical" style={{ width: '100%' }}>
            {data?.circulars.map((c) => (
              <Card key={c.id} type="inner" title={c.title} extra={<Button type="primary" onClick={() => { setCircularId(c.id); setStep(0); }}>{t('applyNow')}</Button>}>
                <Descriptions column={{ xs: 1, sm: 2 }} size="small">
                  <Descriptions.Item label={t('classes')}>{c.classes.map(local).join(', ')}</Descriptions.Item>
                  <Descriptions.Item label={t('fee')}>{c.fee} ৳</Descriptions.Item>
                  <Descriptions.Item label={t('lastDate')}>{dayjs(c.closesAt).format('DD MMMM YYYY')}</Descriptions.Item>
                </Descriptions>
                {c.instructions && <Typography.Paragraph style={{ whiteSpace: 'pre-line', marginTop: 8, marginBottom: 0 }}>{c.instructions}</Typography.Paragraph>}
              </Card>
            ))}
          </Space>
        </Card>
      </PublicShell>
    );
  }

  // ------------------------------------------------------------ the form
  const address = (prefix: 'presentAddress' | 'permanentAddress') => (
    <Row gutter={12}>
      {(['village', 'postOffice', 'upazila', 'district'] as const).map((f) => (
        <Col xs={24} sm={12} key={f}>
          <Form.Item name={[prefix, f]} label={ts(f)}><Input maxLength={150} /></Form.Item>
        </Col>
      ))}
    </Row>
  );

  return (
    <PublicShell title={circular.title}>
      <Card>
        <Steps current={step} size="small" style={{ marginBottom: 24 }} items={[{ title: t('stepStudent') }, { title: t('stepParents') }, { title: t('stepPrevious') }]} />
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" initialValues={{ gender: 'MALE', religion: 'ISLAM' }}>
          {/* Honeypot: hidden from people, bots fill it in. */}
          <div aria-hidden style={{ position: 'absolute', left: -10000, height: 0, overflow: 'hidden' }}>
            <Form.Item name="website" label="Website"><Input tabIndex={-1} autoComplete="off" /></Form.Item>
          </div>

          <div style={{ display: step === 0 ? 'block' : 'none' }}>
            <Row gutter={12}>
              <Col xs={24} sm={8}>
                <Form.Item name="classId" label={ts('class')} required>
                  <Select options={circular.classes.map((c) => ({ value: c.id, label: local(c) }))} />
                </Form.Item>
              </Col>
              <Col xs={12} sm={8}>
                <Form.Item name="groupId" label={ts('group')}>
                  <Select allowClear options={data?.groups.map((g) => ({ value: g.id, label: local(g) }))} />
                </Form.Item>
              </Col>
              <Col xs={12} sm={8}>
                <Form.Item name="shiftId" label={ts('shift')}>
                  <Select allowClear options={data?.shifts.map((g) => ({ value: g.id, label: local(g) }))} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}><Form.Item name="name" label={t('nameEn')} required><Input maxLength={150} /></Form.Item></Col>
              <Col xs={24} sm={12}><Form.Item name="nameBn" label={ts('nameBn')}><Input maxLength={150} /></Form.Item></Col>
              <Col xs={24} sm={12}>
                <Form.Item name="gender" label={ts('gender')} required>
                  <Radio.Group options={GENDERS.map((g) => ({ value: g, label: ts(`genders.${g}`) }))} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="religion" label={ts('religion')} required>
                  <Select options={RELIGIONS.map((r) => ({ value: r, label: ts(`religions.${r}`) }))} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={8}>
                <Form.Item name="dateOfBirth" label={ts('dateOfBirth')} required>
                  <DatePicker style={{ width: '100%' }} disabledDate={(d) => d.isAfter(dayjs())} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={8}><Form.Item name="birthRegNo" label={ts('birthRegNo')}><Input inputMode="numeric" maxLength={20} /></Form.Item></Col>
              <Col xs={24} sm={8}><Form.Item name="mobile" label={t('mobile')} required extra={t('mobileHelp')}><Input inputMode="tel" maxLength={14} placeholder="01XXXXXXXXX" /></Form.Item></Col>
              <Col xs={24} sm={12}><Form.Item name="email" label={ts('email')}><Input type="email" maxLength={150} /></Form.Item></Col>
            </Row>
          </div>

          <div style={{ display: step === 1 ? 'block' : 'none' }}>
            <Row gutter={12}>
              <Col xs={24} sm={12}><Form.Item name="fatherName" label={ts('fatherName')} required><Input maxLength={150} /></Form.Item></Col>
              <Col xs={24} sm={12}><Form.Item name="motherName" label={ts('motherName')} required><Input maxLength={150} /></Form.Item></Col>
              <Col xs={24} sm={12}><Form.Item name="guardianName" label={ts('guardianName')}><Input maxLength={150} /></Form.Item></Col>
              <Col xs={24} sm={12}><Form.Item name="guardianMobile" label={ts('guardianMobile')}><Input inputMode="tel" maxLength={14} /></Form.Item></Col>
            </Row>
            <Typography.Title level={5}>{ts('presentAddress')}</Typography.Title>
            {address('presentAddress')}
            <Typography.Title level={5}>{ts('permanentAddress')}</Typography.Title>
            {address('permanentAddress')}
          </div>

          <div style={{ display: step === 2 ? 'block' : 'none' }}>
            <Row gutter={12}>
              <Col xs={24} sm={12}><Form.Item name="previousSchool" label={t('previousSchool')}><Input maxLength={200} /></Form.Item></Col>
              <Col xs={12} sm={6}><Form.Item name="previousClass" label={t('previousClass')}><Input maxLength={50} /></Form.Item></Col>
              <Col xs={12} sm={6}><Form.Item name="previousResult" label={t('previousResult')}><Input maxLength={50} /></Form.Item></Col>
            </Row>
            <Alert type="info" showIcon message={t('reviewHelp', { fee: circular.fee })} />
          </div>
        </Form>
        <Space style={{ marginTop: 24, justifyContent: 'space-between', width: '100%' }}>
          <Button onClick={() => (step === 0 ? setCircularId(undefined) : setStep(step - 1))}>{t('back')}</Button>
          {step < 2 ? <Button type="primary" onClick={next}>{t('next')}</Button> : <Button type="primary" loading={busy} onClick={submit}>{t('submit')}</Button>}
        </Space>
      </Card>
    </PublicShell>
  );
}

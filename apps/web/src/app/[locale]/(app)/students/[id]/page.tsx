'use client';

import { ArrowLeftOutlined, IdcardOutlined, UploadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, Descriptions, Form, Input, InputNumber, Row, Skeleton, Space, Switch, Table, Tabs, Tag, Typography, Upload } from 'antd';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { Link } from '@/i18n/routing';
import { PlacementFields, StudentPhoto, useAcademicOptions, type PlacementValue } from '@/lib/academic';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { IdCardModal } from '../id-card-modal';
import type { StudentDetail } from '../types';
import { ProfileForm } from './profile-form';

function EnrollmentForm({ student }: { student: StudentDetail }) {
  const t = useTranslations();
  const ts = useTranslations('students');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const current = student.enrollments.find((e) => e.academicYear.isCurrent) ?? student.enrollments[0];
  const [placement, setPlacement] = useState<PlacementValue>({});
  const [roll, setRoll] = useState<number | null>(current?.roll ?? null);
  const [registrationNo, setRegistrationNo] = useState(current?.registrationNo ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (current) {
      setPlacement({
        academicYearId: current.academicYearId,
        classId: current.classId,
        sectionId: current.sectionId,
        groupId: current.groupId,
        categoryId: current.categoryId,
      });
    } else if (opts) {
      setPlacement({ academicYearId: opts.years.find((y) => y.isCurrent)?.id });
    }
  }, [current, opts]);

  // Switching year loads that year's existing placement, if any.
  const onPlacement = (next: PlacementValue) => {
    if (next.academicYearId !== placement.academicYearId) {
      const e = student.enrollments.find((x) => x.academicYearId === next.academicYearId);
      setRoll(e?.roll ?? null);
      setRegistrationNo(e?.registrationNo ?? '');
      next = e
        ? { academicYearId: e.academicYearId, classId: e.classId, sectionId: e.sectionId, groupId: e.groupId, categoryId: e.categoryId }
        : { academicYearId: next.academicYearId };
    }
    setPlacement(next);
  };

  const save = useMutation({
    mutationFn: () =>
      api<StudentDetail>(`/students/${student.id}/enrollment`, {
        method: 'PATCH',
        body: { ...placement, roll, registrationNo },
      }),
    onSuccess: (s) => {
      setErrors({});
      message.success(t('common.saved'));
      queryClient.setQueryData(['student', student.id], s);
      void queryClient.invalidateQueries({ queryKey: ['students'] });
    },
    onError: (err) => {
      const e = err as ApiError;
      setErrors(Object.fromEntries(Object.entries(e.errors ?? {}).map(([k, v]) => [k, v[0]])));
      message.error(e.message);
    },
  });

  return (
    <Form layout="vertical">
      <Row gutter={16}>
        <PlacementFields value={placement} onChange={onPlacement} errors={errors} span={8} />
        <Col xs={12} md={4}>
          <Form.Item label={ts('roll')} required validateStatus={errors.roll ? 'error' : undefined} help={errors.roll}>
            <InputNumber min={1} value={roll} onChange={setRoll} style={{ width: '100%' }} />
          </Form.Item>
        </Col>
        <Col xs={12} md={4}>
          <Form.Item label={ts('registrationNo')} validateStatus={errors.registrationNo ? 'error' : undefined} help={errors.registrationNo}>
            <Input value={registrationNo} onChange={(e) => setRegistrationNo(e.target.value)} />
          </Form.Item>
        </Col>
      </Row>
      <Button type="primary" loading={save.isPending} onClick={() => save.mutate()}>
        {t('common.save')}
      </Button>
    </Form>
  );
}

function StudentContent() {
  const t = useTranslations();
  const ts = useTranslations('students');
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [photoVersion, setPhotoVersion] = useState(0);

  const { data: student, isLoading, error } = useQuery({
    queryKey: ['student', id],
    queryFn: () => api<StudentDetail>(`/students/${id}`),
  });

  const status = useMutation({
    mutationFn: (isActive: boolean) => api(`/students/${id}/status`, { method: 'PATCH', body: { isActive } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['student', id] });
      void queryClient.invalidateQueries({ queryKey: ['students'] });
    },
    onError: (err) => message.error((err as Error).message),
  });

  const uploadPhoto = async (file: File) => {
    const body = new FormData();
    body.append('file', file);
    try {
      await api(`/students/${id}/photo`, { method: 'POST', body });
      message.success(t('common.saved'));
      setPhotoVersion((v) => v + 1);
      queryClient.setQueryData<StudentDetail>(['student', id], (s) => (s ? { ...s, hasPhoto: true } : s));
      void queryClient.invalidateQueries({ queryKey: ['students'] });
    } catch (err) {
      message.error((err as Error).message);
    }
    return false;
  };

  const [cardOpen, setCardOpen] = useState(false);

  if (isLoading) return <Skeleton active />;
  if (error || !student) return <Alert type="error" showIcon message={(error as Error)?.message ?? 'Not found'} />;

  const current = student.enrollments.find((e) => e.academicYear.isCurrent) ?? student.enrollments[0];

  return (
    <>
      <PageHeader
        title={student.name}
        extra={
          <Space>
            <Button icon={<IdcardOutlined />} onClick={() => setCardOpen(true)}>
              {ts('idCard')}
            </Button>
            <Link href="/students">
              <Button icon={<ArrowLeftOutlined />}>{ts('back')}</Button>
            </Link>
          </Space>
        }
      />
      <IdCardModal open={cardOpen} onClose={() => setCardOpen(false)} scope={{ kind: 'student', studentId: student.id }} />
      <Card style={{ marginBottom: 16 }}>
        <Row gutter={24} align="middle">
          <Col flex="none">
            <Space direction="vertical" align="center">
              <StudentPhoto studentId={student.id} hasPhoto={student.hasPhoto} size={112} version={photoVersion} />
              {can('students:update') && (
                <Upload accept="image/png,image/jpeg,image/webp" showUploadList={false} beforeUpload={uploadPhoto}>
                  <Button size="small" icon={<UploadOutlined />}>
                    {ts('uploadPhoto')}
                  </Button>
                </Upload>
              )}
              <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                {ts('photoHelp')}
              </Typography.Text>
            </Space>
          </Col>
          <Col flex="auto">
            <Descriptions column={{ xs: 1, sm: 2, lg: 3 }} size="small">
              <Descriptions.Item label={ts('studentId')}>
                <Typography.Text strong copyable>{student.studentCode}</Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label={ts('nameBn')}>{student.nameBn}</Descriptions.Item>
              <Descriptions.Item label={ts('status')}>
                <Switch
                  checked={student.isActive}
                  disabled={!can('students:update')}
                  loading={status.isPending}
                  checkedChildren={t('common.active')}
                  unCheckedChildren={t('common.inactive')}
                  onChange={(v) => status.mutate(v)}
                />
              </Descriptions.Item>
              {current && (
                <>
                  <Descriptions.Item label={ts('class')}>
                    {current.class.name} / {current.shift.name} / {current.section.name}
                  </Descriptions.Item>
                  <Descriptions.Item label={ts('roll')}>{current.roll}</Descriptions.Item>
                  <Descriptions.Item label={ts('group')}>{current.group?.name}</Descriptions.Item>
                </>
              )}
              <Descriptions.Item label={ts('guardianMobile')}>{student.guardianMobile ?? student.mobile}</Descriptions.Item>
            </Descriptions>
          </Col>
        </Row>
      </Card>

      <Card>
        <Tabs
          items={[
            { key: 'profile', label: ts('profile'), children: <ProfileForm key={student.id} student={student} /> },
            {
              key: 'academic',
              label: ts('academic'),
              children: (
                <Space direction="vertical" size="large" style={{ width: '100%' }}>
                  <div>
                    <Typography.Title level={5}>{ts('enrollmentHistory')}</Typography.Title>
                    <Table
                      size="small"
                      rowKey="id"
                      pagination={false}
                      dataSource={student.enrollments}
                      columns={[
                        {
                          title: ts('year'),
                          render: (_, e) => (
                            <>
                              {e.academicYear.name} {e.academicYear.isCurrent && <Tag color="blue">{t('academic.current')}</Tag>}
                            </>
                          ),
                        },
                        { title: ts('class'), render: (_, e) => `${e.class.name} / ${e.shift.name} / ${e.section.name}` },
                        { title: ts('roll'), dataIndex: 'roll' },
                        { title: ts('group'), dataIndex: ['group', 'name'] },
                        { title: ts('category'), dataIndex: ['category', 'name'] },
                        { title: ts('registrationNo'), dataIndex: 'registrationNo' },
                      ]}
                    />
                  </div>
                  {can('students:update') && (
                    <div>
                      <Typography.Title level={5}>{ts('editPlacement')}</Typography.Title>
                      <EnrollmentForm student={student} />
                    </div>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}

export default function StudentPage() {
  return (
    <RequirePermission permission="students:view">
      <StudentContent />
    </RequirePermission>
  );
}

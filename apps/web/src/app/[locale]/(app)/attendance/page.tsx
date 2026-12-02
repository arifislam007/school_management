'use client';

import { CheckOutlined, DeleteOutlined } from '@ant-design/icons';
import { ATTENDANCE_STATUSES, type AttendanceStatus } from '@school/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, DatePicker, Form, Input, Popconfirm, Radio, Row, Select, Space, Table, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { useAcademicOptions } from '@/lib/academic';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface SheetStudent {
  studentId: string;
  studentCode: string;
  name: string;
  roll: number;
  status: AttendanceStatus | null;
  source: 'MANUAL' | 'DEVICE' | null;
  inAt: string | null;
  outAt: string | null;
  note: string | null;
  onLeave: boolean;
}
interface Sheet {
  date: string;
  holiday: { title: string } | null;
  taken: boolean;
  section: { class: string; shift: string; name: string };
  students: SheetStudent[];
}

const COLORS: Record<AttendanceStatus, string> = { PRESENT: '#52c41a', ABSENT: '#ff4d4f', LATE: '#faad14', LEAVE: '#1677ff' };
const time = (v: string | null) => (v ? dayjs(v).format('HH:mm') : '');

function TakeContent() {
  const t = useTranslations('attendance');
  const tc = useTranslations('common');
  const ts = useTranslations('students');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const { data: periods } = useQuery({
    queryKey: ['attendance', 'periods'],
    queryFn: () => api<{ id: string; name: string }[]>('/attendance/settings/periods'),
  });

  const [sectionId, setSectionId] = useState<string>();
  const [date, setDate] = useState(dayjs().format('YYYY-MM-DD'));
  const [periodId, setPeriodId] = useState<string>('');
  const [marks, setMarks] = useState<Record<string, { status: AttendanceStatus | null; note?: string }>>({});

  const sheet = useQuery({
    queryKey: ['attendance', 'sheet', sectionId, date, periodId],
    queryFn: () => api<Sheet>('/attendance/sheet', { query: { sectionId, date, periodId: periodId || undefined } }),
    enabled: Boolean(sectionId),
  });

  // Start from saved statuses; students on leave default to LEAVE.
  useEffect(() => {
    if (!sheet.data) return;
    setMarks(
      Object.fromEntries(
        sheet.data.students.map((s) => [s.studentId, { status: s.status ?? (s.onLeave ? 'LEAVE' : null), note: s.note ?? undefined }]),
      ),
    );
  }, [sheet.data]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { PRESENT: 0, ABSENT: 0, LATE: 0, LEAVE: 0, none: 0 };
    Object.values(marks).forEach((m) => c[m.status ?? 'none']++);
    return c;
  }, [marks]);

  const save = useMutation({
    mutationFn: () =>
      api<{ present: number; late: number; absent: number; leave: number }>('/attendance/sheet', {
        method: 'PUT',
        body: {
          sectionId,
          date,
          periodId: periodId || null,
          records: Object.entries(marks)
            .filter(([, m]) => m.status)
            .map(([studentId, m]) => ({ studentId, status: m.status, note: m.note })),
        },
      }),
    onSuccess: (r) => {
      message.success(t('saved', r));
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => message.error((err as Error).message),
  });
  const remove = useMutation({
    mutationFn: () => api('/attendance/sheet', { method: 'DELETE', query: { sectionId, date, periodId: periodId || undefined } }),
    onSuccess: () => {
      message.success(tc('deleted'));
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: (err) => message.error((err as Error).message),
  });

  const setAll = (status: AttendanceStatus) =>
    setMarks((m) =>
      Object.fromEntries(
        Object.entries(m).map(([id, v]) => [id, { ...v, status: sheet.data?.students.find((s) => s.studentId === id)?.onLeave ? 'LEAVE' : status }]),
      ),
    );

  const canSave = can('attendance:create') && Boolean(sheet.data?.students.length) && counts.none === 0;

  return (
    <>
      <PageHeader title={t('title')} />
      <Card style={{ marginBottom: 16 }}>
        <Form layout="vertical">
          <Row gutter={16}>
            <Col xs={24} md={10}>
              <Form.Item label={t('section')}>
                <Select
                  showSearch
                  optionFilterProp="label"
                  value={sectionId}
                  onChange={setSectionId}
                  options={opts?.sections.map((s) => ({ value: s.id, label: s.label }))}
                />
              </Form.Item>
            </Col>
            <Col xs={12} md={6}>
              <Form.Item label={t('date')}>
                <DatePicker
                  style={{ width: '100%' }}
                  allowClear={false}
                  value={dayjs(date)}
                  disabledDate={(d) => d.isAfter(dayjs(), 'day')}
                  onChange={(d) => d && setDate(d.format('YYYY-MM-DD'))}
                />
              </Form.Item>
            </Col>
            <Col xs={12} md={8}>
              <Form.Item label={t('period')}>
                <Select
                  value={periodId}
                  onChange={setPeriodId}
                  options={[{ value: '', label: t('daily') }, ...(periods ?? []).map((p) => ({ value: p.id, label: p.name }))]}
                />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Card>

      {sheet.error && <Alert type="error" showIcon message={(sheet.error as Error).message} style={{ marginBottom: 16 }} />}

      {sheet.data && (
        <Card
          title={`${sheet.data.section.class} / ${sheet.data.section.shift} / ${sheet.data.section.name}`}
          extra={sheet.data.taken ? <Tag color="blue">{t('taken')}</Tag> : <Tag>{t('notTaken')}</Tag>}
        >
          {sheet.data.holiday && <Alert type="warning" showIcon message={t('holiday', { title: sheet.data.holiday.title })} style={{ marginBottom: 16 }} />}
          <Space wrap style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
            <Space wrap>
              <Button icon={<CheckOutlined />} onClick={() => setAll('PRESENT')}>{t('allPresent')}</Button>
              {ATTENDANCE_STATUSES.map((s) => (
                <Tag key={s} color={COLORS[s]}>
                  {t(`status.${s}`)}: {counts[s]}
                </Tag>
              ))}
            </Space>
            <Space>
              {sheet.data.taken && can('attendance:delete') && (
                <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate()}>
                  <Button danger icon={<DeleteOutlined />}>{t('deleteSheet')}</Button>
                </Popconfirm>
              )}
              <Button type="primary" disabled={!canSave} loading={save.isPending} onClick={() => save.mutate()}>
                {t('save')}
              </Button>
            </Space>
          </Space>
          <Table<SheetStudent>
            rowKey="studentId"
            size="small"
            loading={sheet.isFetching}
            dataSource={sheet.data.students}
            pagination={false}
            scroll={{ x: 800 }}
            columns={[
              { title: ts('roll'), dataIndex: 'roll', width: 60 },
              { title: ts('studentId'), dataIndex: 'studentCode', width: 110 },
              {
                title: ts('name'),
                render: (_, s) => (
                  <Space>
                    <Typography.Text>{s.name}</Typography.Text>
                    {s.onLeave && <Tag color="blue">{t('onLeave')}</Tag>}
                    {s.source === 'DEVICE' && <Tag>{t('device')}</Tag>}
                  </Space>
                ),
              },
              {
                title: '',
                width: 330,
                render: (_, s) => (
                  <Radio.Group
                    size="small"
                    optionType="button"
                    buttonStyle="solid"
                    value={marks[s.studentId]?.status}
                    onChange={(e) => setMarks((m) => ({ ...m, [s.studentId]: { ...m[s.studentId], status: e.target.value } }))}
                  >
                    {ATTENDANCE_STATUSES.map((st) => (
                      <Radio.Button key={st} value={st}>{t(`status.${st}`)}</Radio.Button>
                    ))}
                  </Radio.Group>
                ),
              },
              { title: t('inOut'), width: 110, render: (_, s) => [time(s.inAt), time(s.outAt)].filter(Boolean).join(' – ') },
              {
                title: t('note'),
                width: 180,
                render: (_, s) => (
                  <Input
                    size="small"
                    maxLength={200}
                    value={marks[s.studentId]?.note}
                    onChange={(e) => setMarks((m) => ({ ...m, [s.studentId]: { ...m[s.studentId], note: e.target.value } }))}
                  />
                ),
              },
            ]}
          />
        </Card>
      )}
    </>
  );
}

export default function AttendancePage() {
  return (
    <RequirePermission permission="attendance:view">
      <TakeContent />
    </RequirePermission>
  );
}

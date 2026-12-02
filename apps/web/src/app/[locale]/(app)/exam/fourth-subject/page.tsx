'use client';

import { UploadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Select, Space, Table, Typography, Upload } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { currentYearId, useAcademicOptions } from '@/lib/academic';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Row {
  studentId: string;
  studentCode: string;
  name: string;
  roll: number;
  groupId: string | null;
  group: string | null;
  subjectId: string | null;
}
interface Option {
  id: string;
  code: string;
  name: string;
  groupId: string | null;
  group: string | null;
}

export default function FourthSubjectPage() {
  const t = useTranslations('exam');
  const tc = useTranslations('common');
  const ts = useTranslations('students');
  const { can } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();
  const [yearId, setYearId] = useState<string>();
  const [sectionId, setSectionId] = useState<string>();
  const [choice, setChoice] = useState<Record<string, string | null>>({});
  useEffect(() => {
    if (opts && !yearId) setYearId(currentYearId(opts));
  }, [opts, yearId]);
  const { data, isFetching } = useQuery({
    queryKey: ['exam', 'fourth', yearId, sectionId],
    queryFn: () => api<{ options: Option[]; students: Row[] }>('/exams/fourth-subjects', { query: { academicYearId: yearId, sectionId } }),
    enabled: Boolean(yearId && sectionId),
  });
  useEffect(() => {
    if (data) setChoice(Object.fromEntries(data.students.map((s) => [s.studentId, s.subjectId])));
  }, [data]);
  const save = useMutation({
    mutationFn: () => api('/exams/fourth-subjects', { method: 'PUT', body: { academicYearId: yearId, items: Object.entries(choice).map(([studentId, subjectId]) => ({ studentId, subjectId })) } }),
    onSuccess: () => {
      message.success(tc('saved'));
      void queryClient.invalidateQueries({ queryKey: ['exam', 'fourth'] });
    },
    onError: (e) => message.error((e as Error).message, 6),
  });
  const editable = can('exam:update');

  return (
    <RequirePermission permission="exam:view">
      <PageHeader title={t('fourth')} />
      <Card>
        <Typography.Paragraph type="secondary">{t('fourthHelp')}</Typography.Paragraph>
        <Space wrap style={{ marginBottom: 16 }}>
          <Select style={{ width: 100 }} value={yearId} onChange={setYearId} options={opts?.years.map((y) => ({ value: y.id, label: y.name }))} />
          <Select showSearch optionFilterProp="label" placeholder={t('section')} style={{ width: 240 }} value={sectionId} onChange={setSectionId} options={opts?.sections.map((s) => ({ value: s.id, label: s.label }))} />
          {editable && (
            <Upload
              accept=".xlsx,.csv"
              showUploadList={false}
              beforeUpload={async (f) => {
                const fd = new FormData();
                fd.append('file', f);
                fd.append('academicYearId', yearId ?? '');
                try {
                  const r = await api<{ saved: number; errors: unknown[] }>('/exams/fourth-subjects/import', { method: 'POST', body: fd });
                  message.info(t('imported', { saved: r.saved, errors: r.errors.length }));
                  void queryClient.invalidateQueries({ queryKey: ['exam', 'fourth'] });
                } catch (e) {
                  message.error((e as Error).message);
                }
                return false;
              }}
            >
              <Button icon={<UploadOutlined />}>{t('importExcel')}</Button>
            </Upload>
          )}
          <Typography.Text type="secondary">{t('importHelp')}</Typography.Text>
        </Space>
        <Table<Row>
          size="small"
          rowKey="studentId"
          loading={isFetching}
          dataSource={data?.students}
          pagination={false}
          columns={[
            { title: ts('roll'), dataIndex: 'roll', width: 60 },
            { title: ts('studentId'), dataIndex: 'studentCode', width: 110 },
            { title: ts('name'), dataIndex: 'name' },
            { title: ts('group'), dataIndex: 'group', width: 150 },
            {
              title: t('fourth'),
              width: 280,
              render: (_, r) => (
                <Select
                  allowClear
                  disabled={!editable}
                  placeholder={t('none')}
                  style={{ width: '100%' }}
                  value={choice[r.studentId] ?? undefined}
                  onChange={(v) => setChoice((c) => ({ ...c, [r.studentId]: v ?? null }))}
                  options={data?.options.filter((o) => !o.groupId || o.groupId === r.groupId).map((o) => ({ value: o.id, label: `${o.code} ${o.name}` }))}
                />
              ),
            },
          ]}
        />
        {editable && data && (
          <Button type="primary" style={{ marginTop: 16 }} loading={save.isPending} onClick={() => save.mutate()}>{tc('save')}</Button>
        )}
      </Card>
    </RequirePermission>
  );
}

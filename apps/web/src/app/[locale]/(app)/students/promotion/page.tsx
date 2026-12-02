'use client';

import { DownloadOutlined, InboxOutlined } from '@ant-design/icons';
import type { Paginated } from '@school/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, Form, InputNumber, Radio, Result, Row, Select, Space, Table, Tabs, Tag, Typography, Upload } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { currentYearId, downloadFile, useAcademicOptions, useLocalName } from '@/lib/academic';
import { api, ApiError } from '@/lib/api';
import { useExams } from '@/lib/exam';
import type { StudentListRow } from '../types';

interface PlanRow {
  studentId: string;
  studentCode: string;
  name: string;
  fromClass: string;
  fromRoll: number | null;
  toRoll: number | null;
  errors: string[];
}
interface Plan {
  rows: PlanRow[];
  errorCount: number;
}
type RollMode = 'KEEP' | 'SEQUENTIAL' | 'CUSTOM' | 'MERIT';

function PlanTable({ plan }: { plan: Plan }) {
  const t = useTranslations('promotion');
  const ts = useTranslations('students');
  return (
    <Table<PlanRow>
      size="small"
      rowKey="studentId"
      dataSource={plan.rows}
      pagination={false}
      scroll={{ x: 700, y: 420 }}
      rowClassName={(r) => (r.errors.length ? 'import-row-error' : '')}
      columns={[
        { title: ts('studentId'), dataIndex: 'studentCode', width: 110 },
        { title: ts('name'), dataIndex: 'name' },
        { title: t('fromRoll'), dataIndex: 'fromRoll', width: 100 },
        { title: t('toRoll'), dataIndex: 'toRoll', width: 100 },
        {
          title: t('problems'),
          render: (_, r) =>
            r.errors.length ? <Typography.Text type="danger">{r.errors.join('; ')}</Typography.Text> : <Tag color="green">{t('ready')}</Tag>,
        },
      ]}
    />
  );
}

function PromotionContent() {
  const t = useTranslations('promotion');
  const ts = useTranslations('students');
  const name = useLocalName();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { data: opts } = useAcademicOptions();

  const [fromYearId, setFromYearId] = useState<string>();
  const [fromSectionId, setFromSectionId] = useState<string>();
  const [toYearId, setToYearId] = useState<string>();
  const [toClassId, setToClassId] = useState<string>();
  const [toSectionId, setToSectionId] = useState<string>();
  const [toGroupId, setToGroupId] = useState<string | null>(null);
  const [rollMode, setRollMode] = useState<RollMode>('KEEP');
  const [meritExamId, setMeritExamId] = useState<string>();
  const { data: exams } = useExams(fromYearId);
  const [selected, setSelected] = useState<string[]>([]);
  const [customRolls, setCustomRolls] = useState<Record<string, number | null>>({});
  const [plan, setPlan] = useState<Plan>();
  const [done, setDone] = useState<number>();
  const [error, setError] = useState<string>();
  const [file, setFile] = useState<File>();

  useEffect(() => {
    if (opts && !fromYearId) setFromYearId(currentYearId(opts));
  }, [opts, fromYearId]);

  const students = useQuery({
    queryKey: ['students', 'promotion', fromYearId, fromSectionId],
    queryFn: () => api<Paginated<StudentListRow>>('/students', { query: { academicYearId: fromYearId, sectionId: fromSectionId, isActive: 'true', pageSize: 200 } }),
    enabled: Boolean(fromYearId && fromSectionId),
  });

  useEffect(() => {
    setSelected((students.data?.items ?? []).map((s) => s.id));
    setPlan(undefined);
  }, [students.data]);

  const toClass = opts?.classes.find((c) => c.id === toClassId);
  const target = { fromYearId, toYearId, toSectionId, toGroupId: toClass?.hasGroups ? toGroupId : null };
  const body = useMemo(
    () => ({
      ...target,
      rollMode,
      meritExamId: rollMode === 'MERIT' ? meritExamId : undefined,
      students: (students.data?.items ?? [])
        .filter((s) => selected.includes(s.id))
        .map((s) => ({ studentId: s.id, ...(rollMode === 'CUSTOM' ? { roll: customRolls[s.id] ?? undefined } : {}) })),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fromYearId, toYearId, toSectionId, toGroupId, toClass, rollMode, meritExamId, selected, customRolls, students.data],
  );

  const fail = (err: unknown) => {
    const e = err as ApiError & { rows?: PlanRow[] };
    setError(e.errors ? Object.values(e.errors).flat().join('; ') : e.message);
  };
  const reset = () => {
    setPlan(undefined);
    setDone(undefined);
    setError(undefined);
  };

  const check = useMutation({
    mutationFn: () => api<Plan>('/students/promote/plan', { method: 'POST', body }),
    onSuccess: (p) => {
      setError(undefined);
      setPlan(p);
    },
    onError: fail,
  });
  const promote = useMutation({
    mutationFn: () => api<{ count: number }>('/students/promote', { method: 'POST', body }),
    onSuccess: (r) => {
      message.success(t('done', { count: r.count }));
      setDone(r.count);
      void queryClient.invalidateQueries({ queryKey: ['students'] });
    },
    onError: fail,
  });

  const excelForm = () => {
    const fd = new FormData();
    fd.append('file', file!);
    for (const [k, v] of Object.entries(target)) if (v) fd.append(k, v);
    return fd;
  };
  const excelCheck = useMutation({
    mutationFn: (f: File) => {
      setFile(f);
      const fd = new FormData();
      fd.append('file', f);
      for (const [k, v] of Object.entries(target)) if (v) fd.append(k, v);
      return api<Plan>('/students/promote/excel', { method: 'POST', body: fd });
    },
    onSuccess: (p) => {
      setError(undefined);
      setPlan(p);
    },
    onError: fail,
  });
  const excelCommit = useMutation({
    mutationFn: () => api<{ count: number }>('/students/promote/excel', { method: 'POST', body: excelForm(), query: { commit: 'true' } }),
    onSuccess: (r) => {
      message.success(t('done', { count: r.count }));
      setDone(r.count);
      void queryClient.invalidateQueries({ queryKey: ['students'] });
    },
    onError: fail,
  });

  const yearOpts = opts?.years.filter((y) => y.isActive).map((y) => ({ value: y.id, label: y.name }));
  const targetReady = Boolean(fromYearId && toYearId && toSectionId && (!toClass?.hasGroups || toGroupId));

  if (done !== undefined) {
    return (
      <Card>
        <Result status="success" title={t('done', { count: done })} extra={<Button type="primary" onClick={reset}>{t('title')}</Button>} />
      </Card>
    );
  }

  return (
    <>
      <PageHeader title={t('title')} />
      <Card style={{ marginBottom: 16 }}>
        <Form layout="vertical">
          <Row gutter={16}>
            <Col xs={24} lg={10}>
              <Typography.Title level={5}>{t('from')}</Typography.Title>
              <Row gutter={12}>
                <Col span={10}>
                  <Form.Item label={ts('year')}>
                    <Select value={fromYearId} onChange={(v) => { setFromYearId(v); reset(); }} options={yearOpts} />
                  </Form.Item>
                </Col>
                <Col span={14}>
                  <Form.Item label={ts('section')}>
                    <Select
                      showSearch
                      optionFilterProp="label"
                      value={fromSectionId}
                      onChange={(v) => { setFromSectionId(v); reset(); }}
                      options={opts?.sections.map((s) => ({ value: s.id, label: s.label }))}
                    />
                  </Form.Item>
                </Col>
              </Row>
            </Col>
            <Col xs={24} lg={14}>
              <Typography.Title level={5}>{t('to')}</Typography.Title>
              <Row gutter={12}>
                <Col span={6}>
                  <Form.Item label={ts('year')}>
                    <Select value={toYearId} onChange={(v) => { setToYearId(v); reset(); }} options={yearOpts?.filter((y) => y.value !== fromYearId)} />
                  </Form.Item>
                </Col>
                <Col span={6}>
                  <Form.Item label={ts('class')}>
                    <Select value={toClassId} onChange={(v) => { setToClassId(v); setToSectionId(undefined); reset(); }} options={opts?.classes.map((c) => ({ value: c.id, label: name(c) }))} />
                  </Form.Item>
                </Col>
                <Col span={6}>
                  <Form.Item label={ts('section')}>
                    <Select
                      value={toSectionId}
                      disabled={!toClassId}
                      onChange={(v) => { setToSectionId(v); reset(); }}
                      options={opts?.sections.filter((s) => s.classId === toClassId).map((s) => ({ value: s.id, label: s.label }))}
                    />
                  </Form.Item>
                </Col>
                {toClass?.hasGroups && (
                  <Col span={6}>
                    <Form.Item label={ts('group')} required>
                      <Select value={toGroupId ?? undefined} onChange={(v) => { setToGroupId(v); reset(); }} options={opts?.groups.map((g) => ({ value: g.id, label: name(g) }))} />
                    </Form.Item>
                  </Col>
                )}
              </Row>
            </Col>
          </Row>
        </Form>
      </Card>

      {error && <Alert type="error" showIcon message={error} closable onClose={() => setError(undefined)} style={{ marginBottom: 16 }} />}

      <Card>
        <Tabs
          onChange={reset}
          items={[
            {
              key: 'screen',
              label: t('screenTab'),
              children: (
                <Space direction="vertical" style={{ width: '100%' }}>
                  <Form.Item label={t('rollMode')} style={{ marginBottom: 8 }}>
                    <Radio.Group value={rollMode} onChange={(e) => { setRollMode(e.target.value); setPlan(undefined); }}>
                      {(['KEEP', 'SEQUENTIAL', 'CUSTOM', 'MERIT'] as const).map((m) => (
                        <Radio key={m} value={m}>{t(`rollModes.${m}`)}</Radio>
                      ))}
                    </Radio.Group>
                    {rollMode === 'MERIT' && (
                      <Select
                        style={{ width: 220, marginLeft: 8 }}
                        placeholder={t('meritExam')}
                        value={meritExamId}
                        onChange={(v) => { setMeritExamId(v); setPlan(undefined); }}
                        options={exams?.map((e) => ({ value: e.id, label: e.name }))}
                      />
                    )}
                  </Form.Item>
                  {plan ? (
                    <>
                      <PlanTable plan={plan} />
                      <Space>
                        <Button onClick={() => setPlan(undefined)}>{ts('back')}</Button>
                        <Button type="primary" disabled={plan.errorCount > 0} loading={promote.isPending} onClick={() => promote.mutate()}>
                          {t('promote', { count: plan.rows.length })}
                        </Button>
                      </Space>
                    </>
                  ) : (
                    <>
                      <Table<StudentListRow>
                        size="small"
                        rowKey="id"
                        loading={students.isFetching}
                        dataSource={students.data?.items}
                        pagination={false}
                        scroll={{ x: 600, y: 420 }}
                        locale={{ emptyText: fromSectionId ? t('noStudents') : ts('step1') }}
                        rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]) }}
                        columns={[
                          { title: ts('studentId'), dataIndex: 'studentCode', width: 110 },
                          { title: ts('name'), dataIndex: 'name' },
                          { title: t('fromRoll'), dataIndex: ['enrollment', 'roll'], width: 100 },
                          ...(rollMode === 'CUSTOM'
                            ? [{
                                title: t('toRoll'),
                                width: 120,
                                render: (_: unknown, s: StudentListRow) => (
                                  <InputNumber min={1} size="small" value={customRolls[s.id]} onChange={(v) => setCustomRolls((c) => ({ ...c, [s.id]: v }))} />
                                ),
                              }]
                            : []),
                        ]}
                      />
                      <Space>
                        <Typography.Text type="secondary">{t('selected', { count: selected.length })}</Typography.Text>
                        <Button type="primary" disabled={!targetReady || !selected.length || (rollMode === 'MERIT' && !meritExamId)} loading={check.isPending} onClick={() => check.mutate()}>
                          {t('check')}
                        </Button>
                      </Space>
                    </>
                  )}
                </Space>
              ),
            },
            {
              key: 'excel',
              label: t('excelTab'),
              children: (
                <Space direction="vertical" style={{ width: '100%' }}>
                  <Typography.Paragraph type="secondary">{t('excelHelp')}</Typography.Paragraph>
                  <Button icon={<DownloadOutlined />} onClick={() => downloadFile('/students/promote/template', 'promotion-template.xlsx')}>
                    {t('template')}
                  </Button>
                  {plan ? (
                    <>
                      <PlanTable plan={plan} />
                      <Space>
                        <Button onClick={() => setPlan(undefined)}>{ts('back')}</Button>
                        <Button type="primary" disabled={plan.errorCount > 0} loading={excelCommit.isPending} onClick={() => excelCommit.mutate()}>
                          {t('promote', { count: plan.rows.length })}
                        </Button>
                      </Space>
                    </>
                  ) : (
                    <Upload.Dragger
                      accept=".xlsx,.csv"
                      maxCount={1}
                      showUploadList={false}
                      disabled={!targetReady || excelCheck.isPending}
                      beforeUpload={(f) => {
                        excelCheck.mutate(f);
                        return false;
                      }}
                    >
                      <p className="ant-upload-drag-icon"><InboxOutlined /></p>
                      <p className="ant-upload-text">{ts('uploadFile')}</p>
                    </Upload.Dragger>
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

export default function PromotionPage() {
  return (
    <RequirePermission permission="students:promote">
      <PromotionContent />
    </RequirePermission>
  );
}

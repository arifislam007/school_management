'use client';

import { DeleteOutlined, SaveOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Checkbox, InputNumber, Popconfirm, Select, Space, Table, Typography } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api, ApiError } from '@/lib/api';
import { ExamPicker, type ExamPick } from '@/lib/exam';

interface Part {
  shortCodeId: string;
  code: string;
  totalMark: number;
  passMark: number;
}
interface StudentRow {
  studentId: string;
  studentCode: string;
  name: string;
  roll: number;
  marks: Record<string, { obtained: number | null; isAbsent: boolean }>;
}
interface Grid {
  subject: { code: string; name: string };
  parts: Part[];
  students: StudentRow[];
}
type Cell = { obtained: number | null; isAbsent: boolean };

export default function MarkEntryPage() {
  const t = useTranslations('exam');
  const tc = useTranslations('common');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [pick, setPick] = useState<ExamPick>({});
  const [subjectId, setSubjectId] = useState<string>();
  const [cells, setCells] = useState<Record<string, Cell>>({});

  const { data: cfg } = useQuery({
    queryKey: ['exam', 'config', pick.examId, pick.classId],
    queryFn: () => api<{ subjects: { subjectId: string; code: string; name: string; included: boolean }[] }>(`/exams/${pick.examId}/config`, { query: { classId: pick.classId } }),
    enabled: Boolean(pick.examId && pick.classId),
  });
  const grid = useQuery({
    queryKey: ['exam', 'marks', pick.examId, pick.sectionId, subjectId],
    queryFn: () => api<Grid>(`/exams/${pick.examId}/marks`, { query: { sectionId: pick.sectionId, subjectId } }),
    enabled: Boolean(pick.examId && pick.sectionId && subjectId),
    retry: false,
  });
  useEffect(() => {
    if (!grid.data) return;
    const next: Record<string, Cell> = {};
    for (const s of grid.data.students) for (const p of grid.data.parts) next[`${s.studentId}|${p.shortCodeId}`] = s.marks[p.shortCodeId] ?? { obtained: null, isAbsent: false };
    setCells(next);
  }, [grid.data]);

  const save = useMutation({
    mutationFn: () =>
      api<{ saved: number }>(`/exams/${pick.examId}/marks`, {
        method: 'PUT',
        body: {
          sectionId: pick.sectionId,
          subjectId,
          marks: Object.entries(cells).map(([k, c]) => {
            const [studentId, shortCodeId] = k.split('|');
            return { studentId, shortCodeId, obtained: c.isAbsent ? null : c.obtained, isAbsent: c.isAbsent };
          }),
        },
      }),
    onSuccess: (r) => {
      message.success(t('marksSaved', { saved: r.saved }));
      void queryClient.invalidateQueries({ queryKey: ['exam', 'marks'] });
    },
    onError: (e) => {
      const err = e as ApiError;
      message.error(err.errors ? `${err.message}: ${Object.values(err.errors).flat().slice(0, 3).join('; ')}` : err.message, 6);
    },
  });
  const remove = useMutation({
    mutationFn: () => api(`/exams/${pick.examId}/marks`, { method: 'DELETE', query: { sectionId: pick.sectionId, subjectId } }),
    onSuccess: () => {
      message.success(tc('deleted'));
      void queryClient.invalidateQueries({ queryKey: ['exam', 'marks'] });
    },
  });

  const set = (k: string, patch: Partial<Cell>) => setCells((c) => ({ ...c, [k]: { ...c[k], ...patch } }));
  const over = Object.entries(cells).some(([k, c]) => {
    const part = grid.data?.parts.find((p) => p.shortCodeId === k.split('|')[1]);
    return part && c.obtained !== null && c.obtained > part.totalMark;
  });

  return (
    <RequirePermission permission="exam:mark_entry">
      <PageHeader title={t('marks')} />
      <Card style={{ marginBottom: 16 }}>
        <Space wrap>
          <ExamPicker value={pick} onChange={(v) => { setPick(v); setSubjectId(undefined); }} withSection sectionRequired />
          <Select
            style={{ width: 260 }}
            placeholder={t('subject')}
            disabled={!cfg}
            value={subjectId}
            onChange={setSubjectId}
            options={cfg?.subjects.filter((s) => s.included).map((s) => ({ value: s.subjectId, label: `${s.code} ${s.name}` }))}
          />
        </Space>
      </Card>
      {grid.error && <Alert type="error" showIcon message={(grid.error as Error).message} />}
      {grid.data && (
        <Card
          title={`${grid.data.subject.code} ${grid.data.subject.name}`}
          extra={
            <Space>
              <Popconfirm title={tc('confirmDelete')} onConfirm={() => remove.mutate()}>
                <Button danger icon={<DeleteOutlined />}>{t('deleteMarks')}</Button>
              </Popconfirm>
              <Button type="primary" icon={<SaveOutlined />} disabled={over} loading={save.isPending} onClick={() => save.mutate()}>{t('saveMarks')}</Button>
            </Space>
          }
        >
          <Table<StudentRow>
            size="small"
            rowKey="studentId"
            dataSource={grid.data.students}
            pagination={false}
            scroll={{ x: 600 }}
            columns={[
              { title: '#', dataIndex: 'roll', width: 60 },
              { title: 'ID', dataIndex: 'studentCode', width: 110 },
              { title: t('name'), dataIndex: 'name' },
              ...grid.data.parts.map((p, pi) => ({
                key: p.shortCodeId,
                width: 170,
                title: (
                  <>
                    {p.code}
                    <div style={{ fontWeight: 400, fontSize: 11 }}>{p.totalMark} ({t('pass')} {p.passMark})</div>
                  </>
                ),
                render: (_: unknown, s: StudentRow, si: number) => {
                  const k = `${s.studentId}|${p.shortCodeId}`;
                  const c = cells[k] ?? { obtained: null, isAbsent: false };
                  const bad = c.obtained !== null && c.obtained > p.totalMark;
                  return (
                    <Space size={4}>
                      <InputNumber
                        id={`m-${pi}-${si}`}
                        size="small"
                        min={0}
                        max={p.totalMark}
                        step={0.5}
                        disabled={c.isAbsent}
                        status={bad ? 'error' : c.obtained !== null && c.obtained < p.passMark ? 'warning' : undefined}
                        style={{ width: 80 }}
                        value={c.obtained}
                        onChange={(v) => set(k, { obtained: v === null || v === undefined ? null : Number(v) })}
                        onPressEnter={() => document.getElementById(`m-${pi}-${si + 1}`)?.focus()}
                      />
                      <Checkbox checked={c.isAbsent} onChange={(e) => set(k, { isAbsent: e.target.checked, obtained: e.target.checked ? null : c.obtained })}>
                        <Typography.Text type="secondary" style={{ fontSize: 11 }}>{t('absent')}</Typography.Text>
                      </Checkbox>
                    </Space>
                  );
                },
              })),
            ]}
          />
        </Card>
      )}
    </RequirePermission>
  );
}

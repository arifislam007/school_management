'use client';

import { useQuery } from '@tanstack/react-query';
import { Select } from 'antd';
import { useState } from 'react';
import { api } from '@/lib/api';

interface Hit {
  id: string;
  studentCode: string;
  name: string;
  enrollment: { class: { name: string }; section: { name: string }; roll: number } | null;
}

/** Search-as-you-type student selector (by ID, name or mobile). */
export function StudentPicker({
  value,
  onChange,
  placeholder,
  style,
}: {
  value?: string;
  onChange?: (id: string | undefined) => void;
  placeholder?: string;
  style?: React.CSSProperties;
}) {
  const [term, setTerm] = useState('');
  const { data, isFetching } = useQuery({
    queryKey: ['student-search', term],
    queryFn: () => api<Hit[]>('/students/search', { query: { q: term } }),
    enabled: term.length >= 2,
  });
  return (
    <Select
      showSearch
      allowClear
      value={value}
      placeholder={placeholder}
      style={style ?? { width: '100%' }}
      filterOption={false}
      onSearch={setTerm}
      onChange={(v) => onChange?.(v)}
      loading={isFetching}
      notFoundContent={term.length < 2 ? null : undefined}
      options={(data ?? []).map((s) => ({
        value: s.id,
        label: `${s.studentCode} · ${s.name}${s.enrollment ? ` (${s.enrollment.class.name} ${s.enrollment.section.name}, roll ${s.enrollment.roll})` : ''}`,
      }))}
    />
  );
}

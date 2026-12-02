'use client';

import {
  ManOutlined,
  MessageOutlined,
  ApartmentOutlined,
  TeamOutlined,
  UserOutlined,
  WomanOutlined,
  BookOutlined,
} from '@ant-design/icons';
import type { DashboardSummary } from '@school/shared';
import { useQuery } from '@tanstack/react-query';
import { Card, Col, Empty, List, Progress, Row, Skeleton, Statistic, Typography } from 'antd';
import dayjs from 'dayjs';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHeader, RequirePermission } from '@/components/guard';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

function Stat({ title, value, icon, loading }: { title: string; value: number; icon: ReactNode; loading: boolean }) {
  return (
    <Card size="small">
      <Statistic title={title} value={value} prefix={icon} loading={loading} />
    </Card>
  );
}

function DashboardContent() {
  const t = useTranslations('dashboard');
  const locale = useLocale();
  const { user } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<DashboardSummary>('/dashboard'),
  });
  const d = data;
  const att = d?.todayAttendance;
  const attPct = att && att.total ? Math.round((att.present / att.total) * 100) : 0;

  return (
    <>
      <PageHeader title={t('welcome', { name: user?.fullName ?? '' })} />
      <Row gutter={[16, 16]}>
        <Col xs={12} md={8} xl={4}>
          <Stat title={t('totalStudents')} value={d?.totalStudents ?? 0} icon={<TeamOutlined />} loading={isLoading} />
        </Col>
        <Col xs={12} md={8} xl={4}>
          <Stat title={t('male')} value={d?.maleStudents ?? 0} icon={<ManOutlined />} loading={isLoading} />
        </Col>
        <Col xs={12} md={8} xl={4}>
          <Stat title={t('female')} value={d?.femaleStudents ?? 0} icon={<WomanOutlined />} loading={isLoading} />
        </Col>
        <Col xs={12} md={8} xl={4}>
          <Stat title={t('staff')} value={d?.staffCount ?? 0} icon={<UserOutlined />} loading={isLoading} />
        </Col>
        <Col xs={12} md={8} xl={4}>
          <Stat title={t('classes')} value={d?.classCount ?? 0} icon={<BookOutlined />} loading={isLoading} />
        </Col>
        <Col xs={12} md={8} xl={4}>
          <Stat title={t('sections')} value={d?.sectionCount ?? 0} icon={<ApartmentOutlined />} loading={isLoading} />
        </Col>

        <Col xs={24} lg={16}>
          <Card title={t('classWise')} size="small">
            {isLoading ? (
              <Skeleton active />
            ) : d?.classWiseStudents.length ? (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={d.classWiseStudents.map((c) => ({ ...c, className: (locale === 'bn' && c.classNameBn) || c.className }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="className" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="total" fill="#0f766e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Empty description={t('noData')} />
            )}
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <Row gutter={[16, 16]}>
            <Col span={24}>
              <Card title={t('todayAttendance')} size="small">
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <Progress type="circle" percent={attPct} size={80} strokeColor="#0f766e" />
                  <Typography.Text type="secondary">
                    {att?.present ?? 0} / {att?.total ?? 0}
                  </Typography.Text>
                </div>
              </Card>
            </Col>
            <Col span={24}>
              <Card title={t('smsBalance')} size="small">
                <Statistic value={d?.smsBalance.general ?? 0} prefix={<MessageOutlined />} loading={isLoading} />
              </Card>
            </Col>
          </Row>
        </Col>

        <Col xs={24}>
          <Card title={t('latestNotices')} size="small">
            <List
              dataSource={d?.latestNotices ?? []}
              locale={{ emptyText: <Empty description={t('noData')} /> }}
              renderItem={(n) => (
                <List.Item extra={dayjs(n.publishDate).format('DD MMM YYYY')}>{n.title}</List.Item>
              )}
            />
          </Card>
        </Col>
      </Row>
    </>
  );
}

export default function DashboardPage() {
  return (
    <RequirePermission permission="dashboard:view">
      <DashboardContent />
    </RequirePermission>
  );
}

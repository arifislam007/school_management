'use client';

import { BankOutlined, CloudDownloadOutlined, KeyOutlined, LogoutOutlined, MenuFoldOutlined, MenuUnfoldOutlined, UserOutlined } from '@ant-design/icons';
import { Avatar, Button, Dropdown, Grid, Layout, Menu, Space, Tooltip, Typography, type MenuProps } from 'antd';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, usePathname, useRouter } from '@/i18n/routing';
import { useAuth } from '@/lib/auth';
import { activeNav, filterNav, NAV, type NavItem } from '@/lib/nav';

const { Header, Sider, Content } = Layout;

export function AppShell({ children }: { children: ReactNode }) {
  const t = useTranslations();
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const screens = Grid.useBreakpoint();
  const { user, can, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const isMobile = !screens.lg;

  const nav = useMemo(() => filterNav(NAV, (p) => can(p)), [can]);
  const active = activeNav(nav, pathname);
  const [openKeys, setOpenKeys] = useState<string[]>(active.parent ? [active.parent] : []);

  const toMenu = (items: NavItem[]): MenuProps['items'] =>
    items.map((item) =>
      item.children
        ? { key: item.key, icon: item.icon, label: t(`menu.${item.key}`), children: toMenu(item.children) }
        : {
            key: item.key,
            icon: item.icon,
            label: (
              <Link href={item.path ?? '/dashboard'} onClick={() => isMobile && setCollapsed(true)}>
                {t(`menu.${item.key}`)}
              </Link>
            ),
          },
    );

  const userMenu: MenuProps['items'] = [
    { key: 'password', icon: <KeyOutlined />, label: <Link href="/change-password">{t('auth.changePassword')}</Link> },
    { type: 'divider' },
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      danger: true,
      label: t('auth.logout'),
      onClick: async () => {
        await logout();
        router.replace('/login');
      },
    },
  ];

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        width={240}
        theme="light"
        breakpoint="lg"
        collapsedWidth={isMobile ? 0 : 64}
        collapsed={collapsed}
        onCollapse={setCollapsed}
        trigger={null}
        style={{
          borderRight: '1px solid #f0f0f0',
          position: isMobile ? 'fixed' : 'sticky',
          top: 0,
          height: '100vh',
          zIndex: 20,
          overflow: 'auto',
        }}
      >
        <div style={{ height: 56, display: 'flex', alignItems: 'center', padding: '0 20px', fontWeight: 700, color: '#0f766e' }}>
          {collapsed ? <BankOutlined style={{ fontSize: 20 }} aria-label={t('app.title')} /> : t('app.title')}
        </div>
        <Menu
          mode="inline"
          selectedKeys={active.key ? [active.key] : []}
          openKeys={collapsed ? undefined : openKeys}
          onOpenChange={setOpenKeys}
          items={toMenu(nav)}
          style={{ borderInlineEnd: 'none' }}
        />
      </Sider>
      <Layout>
        <Header
          style={{
            background: '#fff',
            padding: '0 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid #f0f0f0',
            position: 'sticky',
            top: 0,
            zIndex: 10,
            height: 56,
          }}
        >
          <Button
            type="text"
            aria-label="Toggle menu"
            icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            onClick={() => setCollapsed(!collapsed)}
          />
          <Space size="middle">
            <Tooltip title={t('menu.downloads')}>
              <Link href="/downloads">
                <Button type="text" icon={<CloudDownloadOutlined />} aria-label={t('menu.downloads')} />
              </Link>
            </Tooltip>
            <Button size="small" onClick={() => router.replace(pathname, { locale: locale === 'en' ? 'bn' : 'en' })}>
              {t('app.language')}
            </Button>
            <Dropdown menu={{ items: userMenu }} trigger={['click']}>
              <Space style={{ cursor: 'pointer' }}>
                <Avatar size="small" icon={<UserOutlined />} style={{ background: '#0f766e' }} />
                {!isMobile && <Typography.Text>{user?.fullName}</Typography.Text>}
              </Space>
            </Dropdown>
          </Space>
        </Header>
        <Content style={{ padding: isMobile ? 12 : 24 }}>{children}</Content>
      </Layout>
    </Layout>
  );
}

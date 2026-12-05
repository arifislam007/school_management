'use client';

import { CheckOutlined, EyeOutlined, IdcardOutlined } from '@ant-design/icons';
import { ID_CARD_COLORS, ID_CARD_MAX, ID_CARD_TEMPLATES, type IdCardColor, type IdCardTemplate } from '@school/shared';
import { Alert, App, Button, DatePicker, Modal, Radio, Space, Switch, Typography } from 'antd';
import type { Dayjs } from 'dayjs';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type CSSProperties } from 'react';
import { api, apiBlob } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useJobStartedNotice } from '@/lib/jobs';

const SWATCH: Record<IdCardColor, [string, string]> = {
  teal: ['#0f766e', '#134e4a'],
  blue: ['#1d4ed8', '#1e3a8a'],
  green: ['#15803d', '#14532d'],
  maroon: ['#9f1239', '#4c0519'],
  purple: ['#6d28d9', '#3b0764'],
  orange: ['#c2410c', '#7c2d12'],
};
const PORTRAIT: Record<IdCardTemplate, boolean> = { classic: false, minimal: false, modern: true, elegant: true };

/** Who the cards are for: one student, chosen students, or everyone the list filters show. */
export type IdCardScope =
  | { kind: 'student'; studentId: string }
  | { kind: 'selected'; studentIds: string[]; academicYearId?: string }
  | { kind: 'filters'; filters: Record<string, string | undefined>; total: number; firstStudentId?: string };

/** A small drawing of each design, in the chosen colour, so the choice is easy to see. */
function Thumb({ template, color }: { template: IdCardTemplate; color: IdCardColor }) {
  const [c, d] = SWATCH[color];
  const portrait = PORTRAIT[template];
  const box: CSSProperties = { position: 'relative', width: portrait ? 54 : 86, height: portrait ? 86 : 54, borderRadius: 4, overflow: 'hidden', background: '#fff', border: '1px solid #ddd' };
  const bar = (w: string | number, top: number, left: number | string, h = 3, bg = '#cbd5e1'): CSSProperties => ({ position: 'absolute', top, left, width: w, height: h, borderRadius: 2, background: bg });
  const photo = (top: number, left: number | string, w: number, h: number, extra: CSSProperties = {}): CSSProperties => ({ position: 'absolute', top, left, width: w, height: h, background: '#e5e7eb', ...extra });
  switch (template) {
    case 'modern':
      return (
        <div style={box}>
          <div style={{ position: 'absolute', inset: 0, height: 32, background: `linear-gradient(135deg,${c},${d})`, clipPath: 'polygon(0 0,100% 0,100% 70%,0 100%)' }} />
          <div style={photo(20, 16, 22, 22, { borderRadius: '50%', border: '2px solid #fff', boxShadow: `0 0 0 1px ${c}` })} />
          <div style={bar(30, 48, 12, 4, '#334155')} />
          <div style={bar(22, 55, 16, 4, c)} />
          <div style={bar(36, 63, 9)} />
          <div style={bar(30, 69, 9)} />
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, background: c }} />
        </div>
      );
    case 'minimal':
      return (
        <div style={{ ...box, border: `2px solid ${c}` }}>
          <div style={bar(40, 5, 6, 4, d)} />
          <div style={{ position: 'absolute', top: 12, left: 5, right: 5, height: 1, background: c }} />
          <div style={bar(36, 18, 6, 4, '#334155')} />
          <div style={bar(24, 25, 6, 3, c)} />
          <div style={bar(32, 31, 6)} />
          <div style={bar(28, 37, 6)} />
          <div style={photo(17, 60, 18, 22, { border: '1px solid #999' })} />
        </div>
      );
    case 'elegant':
      return (
        <div style={box}>
          <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 8, background: `linear-gradient(180deg,${c},${d})` }} />
          <div style={bar(30, 6, 16, 4, d)} />
          <div style={photo(15, 20, 22, 26, { borderRadius: 3, border: `2px solid ${c}` })} />
          <div style={bar(30, 48, 16, 4, '#334155')} />
          <div style={bar(20, 55, 21, 4, c)} />
          <div style={bar(34, 63, 13)} />
          <div style={bar(28, 69, 13)} />
        </div>
      );
    case 'classic':
    default:
      return (
        <div style={box}>
          <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 13, background: `linear-gradient(90deg,${d},${c})` }} />
          <div style={{ position: 'absolute', left: 0, right: 0, top: 13, height: 4, background: `${c}33` }} />
          <div style={photo(20, 5, 18, 22, { borderRadius: 2, border: `2px solid ${c}` })} />
          <div style={bar(40, 21, 28, 4, d)} />
          <div style={bar(46, 28, 28)} />
          <div style={bar(38, 34, 28)} />
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, background: c }} />
        </div>
      );
  }
}

export function IdCardModal({ open, onClose, scope }: { open: boolean; onClose: () => void; scope: IdCardScope }) {
  const t = useTranslations('idCards');
  const locale = useLocale();
  const { can } = useAuth();
  const { message } = App.useApp();
  const notify = useJobStartedNotice();
  const [template, setTemplate] = useState<IdCardTemplate>('classic');
  const [color, setColor] = useState<IdCardColor>('teal');
  const [lang, setLang] = useState<'en' | 'bn'>(locale === 'bn' ? 'bn' : 'en');
  const [backSide, setBackSide] = useState(true);
  const [validUntil, setValidUntil] = useState<Dayjs | null>(null);
  const [busy, setBusy] = useState<'preview' | 'make' | null>(null);

  const options = { template, color, lang, backSide, validUntil: validUntil?.format('YYYY-MM-DD') };
  const count = scope.kind === 'student' ? 1 : scope.kind === 'selected' ? scope.studentIds.length : scope.total;
  const tooMany = count > ID_CARD_MAX;
  const firstId = scope.kind === 'student' ? scope.studentId : scope.kind === 'selected' ? scope.studentIds[0] : scope.firstStudentId;

  const openCard = async (studentId: string) => {
    const query = new URLSearchParams(Object.entries(options).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
    const blob = await apiBlob(`/students/${studentId}/id-card?${query}`);
    window.open(URL.createObjectURL(blob), '_blank', 'noopener');
  };

  const run = async (what: 'preview' | 'make') => {
    setBusy(what);
    try {
      if (what === 'preview' || scope.kind === 'student') {
        await openCard(firstId!);
      } else {
        const body =
          scope.kind === 'selected'
            ? { ...options, studentIds: scope.studentIds, filters: { academicYearId: scope.academicYearId } }
            : { ...options, filters: scope.filters };
        await api('/students/id-cards/export', { method: 'POST', body });
        notify();
        onClose();
      }
    } catch (e) {
      message.error((e as Error).message, 8);
    } finally {
      setBusy(null);
    }
  };

  const scopeText =
    scope.kind === 'student' ? t('scopeStudent') : scope.kind === 'selected' ? t('scopeSelected', { count }) : t('scopeFilters', { count });

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={640}
      title={
        <Space>
          <IdcardOutlined />
          {t('title')}
        </Space>
      }
      footer={
        <Space>
          <Button onClick={onClose}>{t('cancel')}</Button>
          {firstId && scope.kind !== 'student' && (
            <Button icon={<EyeOutlined />} loading={busy === 'preview'} onClick={() => run('preview')}>
              {t('preview')}
            </Button>
          )}
          <Button
            type="primary"
            icon={<IdcardOutlined />}
            loading={busy === 'make'}
            disabled={!count || tooMany || (scope.kind !== 'student' && !can('students:export'))}
            onClick={() => run('make')}
          >
            {scope.kind === 'student' ? t('open') : t('make', { count })}
          </Button>
        </Space>
      }
    >
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <Typography.Text type="secondary">{scopeText}</Typography.Text>
        {tooMany && <Alert type="warning" showIcon message={t('tooMany', { max: ID_CARD_MAX })} />}

        <div>
          <Typography.Text strong>{t('template')}</Typography.Text>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 8 }}>
            {ID_CARD_TEMPLATES.map((tpl) => {
              const on = tpl === template;
              return (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => setTemplate(tpl)}
                  aria-pressed={on}
                  style={{
                    cursor: 'pointer',
                    width: 128,
                    padding: 8,
                    borderRadius: 8,
                    background: on ? '#f0fdfa' : '#fff',
                    border: on ? `2px solid ${SWATCH[color][0]}` : '2px solid #e5e7eb',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <div style={{ height: 90, display: 'flex', alignItems: 'center' }}>
                    <Thumb template={tpl} color={color} />
                  </div>
                  <span style={{ fontWeight: 600 }}>
                    {on && <CheckOutlined style={{ marginRight: 4 }} />}
                    {t(`templates.${tpl}`)}
                  </span>
                  <span style={{ fontSize: 11, color: '#888' }}>{PORTRAIT[tpl] ? t('portrait') : t('landscape')}</span>
                </button>
              );
            })}
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t(`templateHelp.${template}`)}
          </Typography.Text>
        </div>

        <div>
          <Typography.Text strong>{t('color')}</Typography.Text>
          <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
            {ID_CARD_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                title={t(`colors.${c}`)}
                aria-label={t(`colors.${c}`)}
                aria-pressed={c === color}
                onClick={() => setColor(c)}
                style={{
                  cursor: 'pointer',
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  background: SWATCH[c][0],
                  border: c === color ? '3px solid #111' : '3px solid #fff',
                  boxShadow: '0 0 0 1px #ccc',
                }}
              />
            ))}
          </div>
        </div>

        <Space wrap size="large">
          <Space direction="vertical" size={4}>
            <Typography.Text strong>{t('language')}</Typography.Text>
            <Radio.Group value={lang} onChange={(e) => setLang(e.target.value)} optionType="button" options={[{ value: 'en', label: 'English' }, { value: 'bn', label: 'বাংলা' }]} />
          </Space>
          <Space direction="vertical" size={4}>
            <Typography.Text strong>{t('validUntil')}</Typography.Text>
            <DatePicker value={validUntil} onChange={setValidUntil} placeholder={t('validUntilDefault')} style={{ width: 200 }} />
          </Space>
          <Space direction="vertical" size={4}>
            <Typography.Text strong>{t('backSide')}</Typography.Text>
            <Switch checked={backSide} onChange={setBackSide} />
          </Space>
        </Space>

        <Alert type="info" showIcon message={t('print')} description={backSide ? t('printBack') : undefined} />
      </Space>
    </Modal>
  );
}

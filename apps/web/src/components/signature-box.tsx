'use client';

import { DeleteOutlined, UploadOutlined } from '@ant-design/icons';
import { App, Button, Popconfirm, Space, Typography, Upload } from 'antd';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { api, apiBlob, ApiError } from '@/lib/api';

/**
 * Shows a signature image with Upload / Remove. `path` serves GET (image), POST (upload, field
 * "file") and DELETE. The image is fetched with the access token, so a plain <img src> won't do.
 */
export function SignatureBox({ path, editable, onChange }: { path: string; editable: boolean; onChange?: () => void }) {
  const t = useTranslations('signature');
  const tc = useTranslations('common');
  const { message } = App.useApp();
  const [url, setUrl] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let objectUrl: string | undefined;
    let cancelled = false;
    apiBlob(path)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((e) => {
        if (!cancelled && !(e instanceof ApiError && e.status === 404)) message.error((e as Error).message);
        if (!cancelled) setUrl(null);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, version, message]);

  const upload = async (file: File) => {
    const body = new FormData();
    body.append('file', file);
    setBusy(true);
    try {
      await api(path, { method: 'POST', body });
      message.success(tc('saved'));
      setVersion((v) => v + 1);
      onChange?.();
    } catch (e) {
      message.error((e as Error).message, 6);
    } finally {
      setBusy(false);
    }
    return false;
  };

  const remove = async () => {
    try {
      await api(path, { method: 'DELETE' });
      setUrl(null);
      onChange?.();
    } catch (e) {
      message.error((e as Error).message);
    }
  };

  return (
    <Space direction="vertical" align="center" style={{ width: '100%' }}>
      <div style={{ width: 240, height: 90, border: '1px dashed #bbb', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fafafa' }}>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" style={{ maxWidth: '95%', maxHeight: 80, objectFit: 'contain' }} />
        ) : (
          <Typography.Text type="secondary">{t('none')}</Typography.Text>
        )}
      </div>
      {editable && (
        <Space>
          <Upload accept="image/png,image/jpeg,image/webp" showUploadList={false} beforeUpload={upload}>
            <Button icon={<UploadOutlined />} loading={busy}>{url ? t('replace') : t('upload')}</Button>
          </Upload>
          {url && (
            <Popconfirm title={t('removeConfirm')} onConfirm={remove}>
              <Button danger icon={<DeleteOutlined />}>{t('remove')}</Button>
            </Popconfirm>
          )}
        </Space>
      )}
      <Typography.Text type="secondary" style={{ fontSize: 12, textAlign: 'center' }}>{t('help')}</Typography.Text>
    </Space>
  );
}

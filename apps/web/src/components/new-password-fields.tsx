'use client';

import { Input } from 'antd';
import { useTranslations } from 'next-intl';
import type { Control, FieldValues, Path } from 'react-hook-form';
import { Field } from '@/lib/form';

/** "New password" + "Confirm new password" inputs shared by the password forms. */
export function NewPasswordFields<T extends FieldValues & { newPassword: string; confirmPassword: string }>({
  control,
}: {
  control: Control<T>;
}) {
  const t = useTranslations('auth');
  return (
    <>
      <Field
        control={control}
        name={'newPassword' as Path<T>}
        label={t('newPassword')}
        help={t('passwordRule')}
        render={(f) => <Input.Password {...f} autoComplete="new-password" />}
      />
      <Field
        control={control}
        name={'confirmPassword' as Path<T>}
        label={t('confirmPassword')}
        render={(f) => <Input.Password {...f} autoComplete="new-password" />}
      />
    </>
  );
}

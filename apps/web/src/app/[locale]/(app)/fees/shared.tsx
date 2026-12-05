'use client';

import { App, Input } from 'antd';
import { useTranslations } from 'next-intl';
import { api } from '@/lib/api';

export interface Due {
  id: string;
  academicYearId: string;
  year: string;
  feeHeadId: string;
  feeHead: string;
  kind: string;
  period: string;
  label: string;
  dueDate: string;
  amount: number;
  waiver: number;
  paid: number;
  due: number;
  status: 'UNPAID' | 'PARTIAL' | 'PAID' | 'WAIVED';
}

export const DUE_COLORS: Record<string, string> = { UNPAID: 'red', PARTIAL: 'orange', PAID: 'green', WAIVED: 'blue' };

/** Asks for a reason, then cancels a money receipt. */
export function useCancelReceipt(onDone: () => void) {
  const t = useTranslations('fees');
  const { modal, message } = App.useApp();
  return (id: string, no: string) => {
    let reason = '';
    modal.confirm({
      title: `${t('cancelReceipt')}: ${no}`,
      content: <Input.TextArea autoFocus rows={2} placeholder={t('cancelReason')} onChange={(e) => (reason = e.target.value)} />,
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await api(`/fees/receipts/${id}/cancel`, { method: 'POST', body: { reason } });
          message.success(t('cancelledOk'));
          onDone();
        } catch (e) {
          message.error((e as Error).message);
          throw e;
        }
      },
    });
  };
}

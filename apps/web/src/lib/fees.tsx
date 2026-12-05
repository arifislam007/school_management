'use client';

import { useQuery } from '@tanstack/react-query';
import { App } from 'antd';
import { api, apiBlob } from './api';

export interface FeeHead {
  id: string;
  name: string;
  nameBn: string | null;
  kind: 'ADMISSION' | 'MONTHLY' | 'EXAM' | 'OTHER';
  serial: number;
  isActive: boolean;
  ledgerId: string;
  ledger: { id: string; code: string; name: string } | null;
}

export interface Ledger {
  id: string;
  code: string;
  name: string;
  nameBn: string | null;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  isCashBank: boolean;
  isSystem: boolean;
  systemKey: string | null;
  openingBalance: number;
  isActive: boolean;
  note: string | null;
}

export interface FeeOptions {
  heads: FeeHead[];
  cashLedgers: Ledger[];
  methods: string[];
}

/** Active fee heads, cash/bank accounts and payment methods. */
export function useFeeOptions() {
  return useQuery({ queryKey: ['fee-options'], queryFn: () => api<FeeOptions>('/fees/options'), staleTime: 60_000 });
}

/** Every ledger (for vouchers and reports). */
export function useLedgers(includeInactive = false) {
  return useQuery({ queryKey: ['ledgers', includeInactive], queryFn: () => api<Ledger[]>('/accounts/ledgers', { query: { includeInactive } }), staleTime: 30_000 });
}

/** 1234567.5 → "12,34,567.50" (Bangladeshi grouping). */
export function taka(v: number | null | undefined): string {
  const n = Number(v ?? 0);
  const neg = n < 0;
  const [int, dec] = Math.abs(n).toFixed(2).split('.');
  const last3 = int.slice(-3);
  const rest = int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${rest ? `${rest},${last3}` : last3}.${dec}`;
}

/** Balance with Dr / Cr instead of a minus sign. */
export const drCr = (v: number) => (v === 0 ? '0.00' : `${taka(Math.abs(v))} ${v > 0 ? 'Dr' : 'Cr'}`);

/** Adds money without floating point surprises. */
export const addMoney = (...values: number[]) => values.reduce((s, v) => s + Math.round(Number(v || 0) * 100), 0) / 100;

/** Opens a PDF (receipt, voucher) from the API in a new tab, or saves an Excel file. */
export function useFileActions() {
  const { message } = App.useApp();
  const openPdf = async (path: string) => {
    // Open the tab first: browsers block pop-ups opened after an await.
    const win = window.open('', '_blank');
    try {
      const blob = await apiBlob(path);
      const url = URL.createObjectURL(blob);
      if (win) win.location.href = url;
      else window.open(url, '_blank');
    } catch (e) {
      win?.close();
      message.error((e as Error).message);
    }
  };
  const download = async (path: string, fileName: string) => {
    try {
      const blob = await apiBlob(path);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) {
      message.error((e as Error).message);
    }
  };
  return { openPdf, download };
}

/** Query string for apiBlob paths. */
export const qs = (q: Record<string, string | number | boolean | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  return p.toString();
};

import { Prisma } from '@prisma/client';

/**
 * Money is added up in paisa (integers) so that 0.1 + 0.2 problems never reach the books.
 * Prisma Decimal values, numbers and strings are all accepted.
 */
export const toPaisa = (v: Prisma.Decimal | number | string | null | undefined): number =>
  v === null || v === undefined ? 0 : Math.round(Number(v) * 100);
export const fromPaisa = (p: number): number => p / 100;
export const taka = (v: Prisma.Decimal | number | string | null | undefined): number => fromPaisa(toPaisa(v));

/** 12345.5 → "12,345.50" (Bangladeshi grouping: 12,34,567.00). */
export function formatTaka(v: number): string {
  const neg = v < 0;
  const [int, dec] = Math.abs(v).toFixed(2).split('.');
  const last3 = int.slice(-3);
  const rest = int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${rest ? `${rest},${last3}` : last3}.${dec}`;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below100(n: number): string {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}
function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', r ? below100(r) : ''].filter(Boolean).join(' ');
}

/** Whole taka in words, Bangladeshi style (crore, lakh, thousand). */
function intWordsEn(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  if (crore) parts.push(`${intWordsEn(crore)} Crore`);
  n %= 10_000_000;
  const lakh = Math.floor(n / 100_000);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  n %= 100_000;
  const thousand = Math.floor(n / 1000);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  n %= 1000;
  if (n) parts.push(below1000(n));
  return parts.join(' ');
}

/** 1250.5 → "One Thousand Two Hundred Fifty Taka and Fifty Paisa Only". */
export function takaInWords(v: number): string {
  const p = Math.round(Math.abs(v) * 100);
  const whole = Math.floor(p / 100);
  const paisa = p % 100;
  return `${intWordsEn(whole)} Taka${paisa ? ` and ${below100(paisa)} Paisa` : ''} Only`;
}

// Bangla numbers 0-99 have their own words.
const BN_0_99 =
  'শূন্য এক দুই তিন চার পাঁচ ছয় সাত আট নয় দশ এগারো বারো তেরো চৌদ্দ পনেরো ষোলো সতেরো আঠারো উনিশ বিশ একুশ বাইশ তেইশ চব্বিশ পঁচিশ ছাব্বিশ সাতাশ আটাশ ঊনত্রিশ ত্রিশ একত্রিশ বত্রিশ তেত্রিশ চৌত্রিশ পঁয়ত্রিশ ছত্রিশ সাঁইত্রিশ আটত্রিশ ঊনচল্লিশ চল্লিশ একচল্লিশ বিয়াল্লিশ তেতাল্লিশ চুয়াল্লিশ পঁয়তাল্লিশ ছেচল্লিশ সাতচল্লিশ আটচল্লিশ ঊনপঞ্চাশ পঞ্চাশ একান্ন বাহান্ন তিপ্পান্ন চুয়ান্ন পঞ্চান্ন ছাপ্পান্ন সাতান্ন আটান্ন ঊনষাট ষাট একষট্টি বাষট্টি তেষট্টি চৌষট্টি পঁয়ষট্টি ছেষট্টি সাতষট্টি আটষট্টি ঊনসত্তর সত্তর একাত্তর বাহাত্তর তিয়াত্তর চুয়াত্তর পঁচাত্তর ছিয়াত্তর সাতাত্তর আটাত্তর ঊনআশি আশি একাশি বিরাশি তিরাশি চুরাশি পঁচাশি ছিয়াশি সাতাশি আটাশি ঊননব্বই নব্বই একানব্বই বিরানব্বই তিরানব্বই চুরানব্বই পঁচানব্বই ছিয়ানব্বই সাতানব্বই আটানব্বই নিরানব্বই'.split(
    ' ',
  );

function intWordsBn(n: number): string {
  if (n === 0) return BN_0_99[0];
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  if (crore) parts.push(`${intWordsBn(crore)} কোটি`);
  n %= 10_000_000;
  const lakh = Math.floor(n / 100_000);
  if (lakh) parts.push(`${BN_0_99[lakh]} লক্ষ`);
  n %= 100_000;
  const thousand = Math.floor(n / 1000);
  if (thousand) parts.push(`${BN_0_99[thousand]} হাজার`);
  n %= 1000;
  const hundred = Math.floor(n / 100);
  if (hundred) parts.push(`${BN_0_99[hundred]} শত`);
  n %= 100;
  if (n) parts.push(BN_0_99[n]);
  return parts.join(' ');
}

/** 1250.5 → "এক হাজার দুই শত পঞ্চাশ টাকা পঞ্চাশ পয়সা মাত্র". */
export function takaInWordsBn(v: number): string {
  const p = Math.round(Math.abs(v) * 100);
  const whole = Math.floor(p / 100);
  const paisa = p % 100;
  return `${intWordsBn(whole)} টাকা${paisa ? ` ${BN_0_99[paisa]} পয়সা` : ''} মাত্র`;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export const bnDigits = (s: string): string => s.replace(/\d/g, (d) => BN_DIGITS[Number(d)]);

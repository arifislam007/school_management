import { BadRequestException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface InitiateInput {
  tranId: string;
  amount: number;
  customer: { name: string; mobile: string; email?: string | null };
  productName: string;
  /** Where the provider sends the browser / server callbacks. */
  urls: { success: string; fail: string; cancel: string; ipn: string };
}

export interface VerifiedPayment {
  tranId: string;
  ok: boolean;
  amount?: number;
  providerRef?: string;
  message?: string;
  raw: unknown;
}

export interface PaymentGateway {
  readonly name: string;
  initiate(input: InitiateInput): Promise<{ redirectUrl: string; providerRef?: string }>;
  /** Verifies a callback. Never trust callback fields without this. */
  verify(body: Record<string, unknown>, headers: Record<string, string | undefined>): Promise<VerifiedPayment>;
}

function secret(): string {
  const s = process.env.PAYMENT_WEBHOOK_SECRET || process.env.JWT_ACCESS_SECRET;
  if (!s) throw new Error('PAYMENT_WEBHOOK_SECRET is not set');
  return `payment-webhook:${s}`;
}

export function signMockPayload(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Test provider. The "payment page" is a page of our own web app; completing it sends a
 * webhook signed with HMAC-SHA256, verified exactly like a real provider callback.
 */
export class MockPaymentGateway implements PaymentGateway {
  readonly name = 'MOCK';

  async initiate(input: InitiateInput) {
    // Relative, so it works on whatever address the applicant opened the site with.
    return { redirectUrl: `/en/admission/mock-pay?tran=${encodeURIComponent(input.tranId)}&amount=${input.amount}` };
  }

  async verify(body: Record<string, unknown>, headers: Record<string, string | undefined>): Promise<VerifiedPayment> {
    const signature = headers['x-signature'] ?? '';
    const payload = JSON.stringify({ tranId: body.tranId, amount: body.amount, status: body.status });
    const valid = Boolean(signature) && safeEqual(signature, signMockPayload(payload));
    if (!valid) return { tranId: String(body.tranId ?? ''), ok: false, message: 'Invalid signature', raw: body };
    return { tranId: String(body.tranId), ok: body.status === 'PAID', amount: Number(body.amount), providerRef: `mock-${body.tranId}`, raw: body };
  }
}

/**
 * SSLCommerz (v4 API). Credentials from SSLCOMMERZ_STORE_ID / SSLCOMMERZ_STORE_PASSWORD,
 * sandbox unless SSLCOMMERZ_SANDBOX=false. Every callback is re-checked with the SSLCommerz
 * validation API. Test against the sandbox before going live.
 */
export class SslCommerzGateway implements PaymentGateway {
  readonly name = 'SSLCOMMERZ';
  private readonly base = process.env.SSLCOMMERZ_SANDBOX === 'false' ? 'https://securepay.sslcommerz.com' : 'https://sandbox.sslcommerz.com';
  private readonly storeId = process.env.SSLCOMMERZ_STORE_ID ?? '';
  private readonly storePassword = process.env.SSLCOMMERZ_STORE_PASSWORD ?? '';

  private assertConfigured() {
    if (!this.storeId || !this.storePassword) throw new BadRequestException('SSLCommerz is not configured yet. Please choose another payment method.');
  }

  async initiate(input: InitiateInput) {
    this.assertConfigured();
    if (!/^https?:\/\//.test(input.urls.ipn)) {
      throw new BadRequestException('SSLCommerz needs the public address of the site. Set WEB_URL in .env (e.g. https://school.example.com).');
    }
    const form = new URLSearchParams({
      store_id: this.storeId,
      store_passwd: this.storePassword,
      total_amount: input.amount.toFixed(2),
      currency: 'BDT',
      tran_id: input.tranId,
      success_url: input.urls.success,
      fail_url: input.urls.fail,
      cancel_url: input.urls.cancel,
      ipn_url: input.urls.ipn,
      cus_name: input.customer.name,
      cus_phone: input.customer.mobile,
      cus_email: input.customer.email || 'noreply@example.com',
      cus_add1: 'Bangladesh',
      cus_city: 'Dhaka',
      cus_country: 'Bangladesh',
      shipping_method: 'NO',
      num_of_item: '1',
      product_name: input.productName,
      product_category: 'Admission',
      product_profile: 'non-physical-goods',
    });
    const res = await fetch(`${this.base}/gwprocess/v4/api.php`, { method: 'POST', body: form, signal: AbortSignal.timeout(20_000) });
    const json = (await res.json().catch(() => ({}))) as { status?: string; GatewayPageURL?: string; sessionkey?: string; failedreason?: string };
    if (json.status !== 'SUCCESS' || !json.GatewayPageURL) throw new BadRequestException(`SSLCommerz: ${json.failedreason ?? 'could not start the payment'}`);
    return { redirectUrl: json.GatewayPageURL, providerRef: json.sessionkey };
  }

  async verify(body: Record<string, unknown>): Promise<VerifiedPayment> {
    this.assertConfigured();
    const valId = String(body.val_id ?? '');
    const tranId = String(body.tran_id ?? '');
    if (!valId) return { tranId, ok: false, message: String(body.status ?? 'No validation id'), raw: body };
    const url = `${this.base}/validator/api/validationserverAPI.php?val_id=${encodeURIComponent(valId)}&store_id=${encodeURIComponent(this.storeId)}&store_passwd=${encodeURIComponent(this.storePassword)}&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const json = (await res.json().catch(() => ({}))) as { status?: string; tran_id?: string; amount?: string; bank_tran_id?: string };
    const ok = (json.status === 'VALID' || json.status === 'VALIDATED') && json.tran_id === tranId;
    return { tranId, ok, amount: Number(json.amount), providerRef: json.bank_tran_id ?? valId, message: json.status, raw: json };
  }
}

/** bKash / Nagad need merchant onboarding; until then they report clearly that they are not connected. */
export class NotConnectedGateway implements PaymentGateway {
  constructor(readonly name: string) {}
  async initiate(): Promise<never> {
    throw new BadRequestException(`${this.name === 'BKASH' ? 'bKash' : 'Nagad'} payment is not connected yet. Please choose another payment method.`);
  }
  async verify(body: Record<string, unknown>): Promise<VerifiedPayment> {
    return { tranId: String(body.tranId ?? ''), ok: false, message: 'Provider not connected', raw: body };
  }
}

export function createPaymentGateway(provider: string): PaymentGateway {
  switch (provider) {
    case 'MOCK':
      if (process.env.PAYMENTS_MOCK_ENABLED === 'false') throw new BadRequestException('Test payments are turned off');
      return new MockPaymentGateway();
    case 'SSLCOMMERZ':
      return new SslCommerzGateway();
    case 'BKASH':
    case 'NAGAD':
      return new NotConnectedGateway(provider);
    default:
      throw new BadRequestException('Unknown payment method');
  }
}

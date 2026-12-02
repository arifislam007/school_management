import { Logger } from '@nestjs/common';
import { toInternationalBd } from '@school/shared';

export interface SendResult {
  ok: boolean;
  messageId?: string;
  /** DELIVERED when the provider confirms delivery immediately (mock), else SENT. */
  status?: 'SENT' | 'DELIVERED';
  error?: string;
  /** True when retrying may help (network error, provider busy). */
  retryable?: boolean;
}

export interface SmsGateway {
  readonly name: string;
  send(to: string, text: string, opts: { unicode: boolean; senderId?: string }): Promise<SendResult>;
  /** Balance at the provider, when the provider offers it. */
  balance?(): Promise<{ general?: number; masking?: number } | null>;
}

export type GatewayCredentials = Record<string, string>;

async function http(url: string, init: RequestInit, timeoutMs = 15_000): Promise<{ status: number; text: string }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  return { status: res.status, text: await res.text() };
}

const safeJson = (text: string): Record<string, unknown> | null => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** For development and tests: never sends. Numbers ending in 0000 fail, to exercise error handling. */
export class MockGateway implements SmsGateway {
  readonly name = 'MOCK';
  private readonly logger = new Logger('MockSms');

  async send(to: string, text: string): Promise<SendResult> {
    if (to.endsWith('0000')) return { ok: false, error: 'Mock: number rejected', retryable: false };
    this.logger.debug({ to, text }, 'SMS (mock, not sent)');
    return { ok: true, status: 'DELIVERED', messageId: `mock-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` };
  }

  async balance() {
    return null;
  }
}

/**
 * SSL Wireless "SMS Plus" API v3. Credentials: { apiToken, sid }.
 * Verify the endpoints and response fields with SSL Wireless before going live.
 */
export class SslWirelessGateway implements SmsGateway {
  readonly name = 'SSL_WIRELESS';
  constructor(
    private readonly creds: GatewayCredentials,
    private readonly baseUrl = 'https://smsplus.sslwireless.com',
  ) {}

  async send(to: string, text: string, opts: { senderId?: string }): Promise<SendResult> {
    if (!this.creds.apiToken || !(opts.senderId || this.creds.sid)) return { ok: false, error: 'SSL Wireless: API token or SID missing' };
    try {
      const res = await http(`${this.baseUrl}/api/v3/send-sms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          api_token: this.creds.apiToken,
          sid: opts.senderId || this.creds.sid,
          msisdn: toInternationalBd(to),
          sms: text,
          csms_id: `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(0, 20),
        }),
      });
      const body = safeJson(res.text);
      if (res.status < 300 && body?.status === 'SUCCESS') {
        const info = (body.smsinfo as { reference_id?: string }[] | undefined)?.[0];
        return { ok: true, status: 'SENT', messageId: info?.reference_id };
      }
      return { ok: false, error: `SSL Wireless: ${String(body?.error_message ?? res.text).slice(0, 200)}`, retryable: res.status >= 500 };
    } catch (err) {
      return { ok: false, error: `SSL Wireless: ${(err as Error).message}`, retryable: true };
    }
  }

  async balance() {
    try {
      const res = await http(`${this.baseUrl}/api/v3/balance?api_token=${encodeURIComponent(this.creds.apiToken ?? '')}&sid=${encodeURIComponent(this.creds.sid ?? '')}`, { method: 'GET' });
      const body = safeJson(res.text);
      const value = Number((body?.balance as Record<string, unknown> | undefined)?.amount ?? body?.balance);
      return Number.isFinite(value) ? { general: value } : null;
    } catch {
      return null;
    }
  }
}

/**
 * BulkSMSBD API. Credentials: { apiKey }. Sender id is required by the provider.
 * Verify the endpoints and response codes with BulkSMSBD before going live.
 */
export class BulkSmsBdGateway implements SmsGateway {
  readonly name = 'BULKSMSBD';
  constructor(
    private readonly creds: GatewayCredentials,
    private readonly baseUrl = 'https://bulksmsbd.net',
  ) {}

  async send(to: string, text: string, opts: { unicode: boolean; senderId?: string }): Promise<SendResult> {
    if (!this.creds.apiKey) return { ok: false, error: 'BulkSMSBD: API key missing' };
    const params = new URLSearchParams({
      api_key: this.creds.apiKey,
      type: opts.unicode ? 'unicode' : 'text',
      number: toInternationalBd(to),
      senderid: opts.senderId ?? '',
      message: text,
    });
    try {
      const res = await http(`${this.baseUrl}/api/smsapi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });
      const body = safeJson(res.text);
      const code = Number(body?.response_code);
      if (code === 202) return { ok: true, status: 'SENT', messageId: body?.message_id ? String(body.message_id) : undefined };
      return { ok: false, error: `BulkSMSBD: ${String(body?.error_message ?? body?.success_message ?? res.text).slice(0, 200)}`, retryable: res.status >= 500 };
    } catch (err) {
      return { ok: false, error: `BulkSMSBD: ${(err as Error).message}`, retryable: true };
    }
  }

  async balance() {
    try {
      const res = await http(`${this.baseUrl}/api/getBalanceApi?api_key=${encodeURIComponent(this.creds.apiKey ?? '')}`, { method: 'GET' });
      const value = Number(safeJson(res.text)?.balance);
      return Number.isFinite(value) ? { general: value } : null;
    } catch {
      return null;
    }
  }
}

export function createGateway(provider: string, creds: GatewayCredentials): SmsGateway {
  switch (provider) {
    case 'SSL_WIRELESS':
      return new SslWirelessGateway(creds);
    case 'BULKSMSBD':
      return new BulkSmsBdGateway(creds);
    default:
      return new MockGateway();
  }
}

import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { SmsBalanceType } from '@prisma/client';
import {
  SMS_EVENT_KEYS,
  type AuthUser,
  type gatewaySchema,
  type purchaseRequestSchema,
  type SmsEventKey,
  type smsEventSettingsSchema,
  type smsTemplateSchema,
} from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { decryptJson, encryptJson, maskSecret } from '../../common/crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { createGateway, type GatewayCredentials, type SmsGateway } from './gateways';

export const DEFAULT_EVENT_SETTINGS: Record<SmsEventKey, { enabled: boolean; body: string }> = {
  attendance_absent: { enabled: false, body: 'Dear guardian, {name} (Roll {roll}, {class} {section}) was absent today, {date}. - {school}' },
  attendance_late: { enabled: false, body: 'Dear guardian, {name} (Roll {roll}, {class} {section}) came late today, {date}. - {school}' },
  student_registered: { enabled: false, body: 'Welcome to {school}. {name} is registered. Student ID: {id}.' },
  result_published: { enabled: false, body: '{name} (Roll {roll}, {class}) got GPA {gpa} in {exam}. - {school}' },
  admission_paid: { enabled: false, body: 'Payment received for admission application {id}. - {school}' },
};

const EVENTS_KEY = 'sms_events';

@Injectable()
export class SmsSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.db;
  }

  // ---------------------------------------------------------------- gateway

  async gatewayConfig() {
    return this.db.smsGatewayConfig.findFirst();
  }

  /** Gateway settings for display: credentials are never returned, only masked. */
  async gatewayView() {
    const cfg = await this.gatewayConfig();
    if (!cfg) return { provider: 'MOCK', senderId: null, maskingSenderId: null, costGeneral: 0.35, costMasking: 0.6, isActive: true, credentials: {} };
    const creds = cfg.credentialsEncrypted ? this.safeDecrypt(cfg.credentialsEncrypted) : {};
    return {
      provider: cfg.provider,
      senderId: cfg.senderId,
      maskingSenderId: cfg.maskingSenderId,
      costGeneral: Number(cfg.costGeneral),
      costMasking: Number(cfg.costMasking),
      isActive: cfg.isActive,
      credentials: Object.fromEntries(Object.entries(creds).map(([k, v]) => [k, maskSecret(v)])),
    };
  }

  async saveGateway(data: z.output<typeof gatewaySchema>) {
    const existing = await this.gatewayConfig();
    const values = {
      provider: data.provider,
      senderId: data.senderId ?? null,
      maskingSenderId: data.maskingSenderId ?? null,
      costGeneral: data.costGeneral,
      costMasking: data.costMasking,
      isActive: data.isActive,
      // Only replace credentials when new ones are given.
      ...(data.credentials && Object.keys(data.credentials).length ? { credentialsEncrypted: encryptJson(data.credentials) } : {}),
    };
    if (existing) await this.db.smsGatewayConfig.update({ where: { id: existing.id }, data: values });
    else await this.db.smsGatewayConfig.create({ data: { ...values, instituteId: RequestContext.requireInstituteId() } });
    await this.audit.log({
      module: 'sms',
      entity: 'SmsGatewayConfig',
      action: existing ? 'UPDATE' : 'CREATE',
      after: { ...values, credentialsEncrypted: undefined, credentialsChanged: Boolean(data.credentials && Object.keys(data.credentials).length) },
    });
    return this.gatewayView();
  }

  /** The gateway to send with. Disabled config falls back to nothing (sending is refused). */
  async gateway(): Promise<{ gateway: SmsGateway; senderId?: string; maskingSenderId?: string } | null> {
    const cfg = await this.gatewayConfig();
    if (cfg && !cfg.isActive) return null;
    const creds: GatewayCredentials = cfg?.credentialsEncrypted ? this.safeDecrypt(cfg.credentialsEncrypted) : {};
    return {
      gateway: createGateway(cfg?.provider ?? 'MOCK', creds),
      senderId: cfg?.senderId ?? undefined,
      maskingSenderId: cfg?.maskingSenderId ?? undefined,
    };
  }

  private safeDecrypt(value: string): GatewayCredentials {
    try {
      return decryptJson<GatewayCredentials>(value);
    } catch {
      return {};
    }
  }

  // ---------------------------------------------------------------- templates

  templates() {
    return this.db.smsTemplate.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] });
  }
  async saveTemplate(data: z.output<typeof smsTemplateSchema>, id?: string) {
    const dup = await this.db.smsTemplate.findFirst({ where: { name: { equals: data.name, mode: 'insensitive' }, ...(id ? { id: { not: id } } : {}) } });
    if (dup) throw new ConflictException('A template with this name already exists');
    if (id && !(await this.db.smsTemplate.findFirst({ where: { id } }))) throw new NotFoundException('Template not found');
    const row = id
      ? await this.db.smsTemplate.update({ where: { id }, data })
      : await this.db.smsTemplate.create({ data: { ...data, instituteId: RequestContext.requireInstituteId() } });
    await this.audit.log({ module: 'sms', entity: 'SmsTemplate', entityId: row.id, action: id ? 'UPDATE' : 'CREATE', after: row });
    return row;
  }
  async removeTemplate(id: string) {
    const row = await this.db.smsTemplate.findFirst({ where: { id } });
    if (!row) throw new NotFoundException('Template not found');
    await this.db.smsTemplate.update({ where: { id }, data: { deletedAt: new Date(), name: `${row.name}__deleted__${Date.now()}` } });
    await this.audit.log({ module: 'sms', entity: 'SmsTemplate', entityId: id, action: 'DELETE', before: row });
  }

  // ---------------------------------------------------------------- automatic (event) SMS

  async eventSettings(): Promise<Record<SmsEventKey, { enabled: boolean; body: string }>> {
    const row = await this.db.setting.findFirst({ where: { key: EVENTS_KEY } });
    const saved = (row?.value ?? {}) as Partial<Record<SmsEventKey, { enabled: boolean; body: string }>>;
    return Object.fromEntries(SMS_EVENT_KEYS.map((k) => [k, { ...DEFAULT_EVENT_SETTINGS[k], ...saved[k] }])) as Record<SmsEventKey, { enabled: boolean; body: string }>;
  }

  async saveEventSettings(data: z.output<typeof smsEventSettingsSchema>) {
    const merged = { ...(await this.eventSettings()), ...data };
    const instituteId = RequestContext.requireInstituteId();
    await this.db.setting.upsert({
      where: { instituteId_key: { instituteId, key: EVENTS_KEY } },
      create: { instituteId, key: EVENTS_KEY, value: merged },
      update: { value: merged },
    });
    await this.audit.log({ module: 'sms', entity: 'SmsEventSettings', action: 'UPDATE', after: merged });
    return merged;
  }

  // ---------------------------------------------------------------- balance

  /** Credit in SMS segments, minus segments already queued to send. */
  async balance() {
    const [sums, queued] = await Promise.all([
      this.db.smsLedger.groupBy({ by: ['type'], _sum: { delta: true } }),
      this.queuedSegments(),
    ]);
    const credit = (t: SmsBalanceType) => sums.find((s) => s.type === t)?._sum.delta ?? 0;
    return {
      general: credit('GENERAL'),
      masking: credit('MASKING'),
      availableGeneral: credit('GENERAL') - queued.general,
      availableMasking: credit('MASKING') - queued.masking,
    };
  }

  private async queuedSegments() {
    const rows = await this.prisma.$queryRaw<{ masking: boolean; segments: bigint }[]>`
      SELECT b.masking, COALESCE(SUM(m.segments), 0) AS segments
      FROM sms_messages m JOIN sms_batches b ON b.id = m.batch_id
      WHERE m.status = 'QUEUED' AND m.institute_id = ${RequestContext.requireInstituteId()}::uuid
      GROUP BY b.masking`;
    return {
      general: Number(rows.find((r) => !r.masking)?.segments ?? 0),
      masking: Number(rows.find((r) => r.masking)?.segments ?? 0),
    };
  }

  async ledger(limit = 100) {
    return this.db.smsLedger.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
  }

  async addLedger(type: SmsBalanceType, delta: number, reason: string, refId?: string) {
    await this.db.smsLedger.create({
      data: { instituteId: RequestContext.requireInstituteId(), type, delta, reason, refId, createdBy: RequestContext.get()?.userId },
    });
  }

  // ---------------------------------------------------------------- purchase requests

  purchaseRequests() {
    return this.db.smsPurchaseRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  }

  async requestPurchase(data: z.output<typeof purchaseRequestSchema>) {
    const row = await this.db.smsPurchaseRequest.create({
      data: { ...data, instituteId: RequestContext.requireInstituteId(), requestedBy: RequestContext.get()?.userId },
    });
    await this.audit.log({ module: 'sms', entity: 'SmsPurchaseRequest', entityId: row.id, action: 'CREATE', after: row });
    return row;
  }

  /** Only a SuperAdmin approves credit, so the person requesting it cannot approve it too. */
  async decide(user: AuthUser, id: string, approve: boolean) {
    if (!user.isSuperAdmin) throw new ForbiddenException('Only a SuperAdmin can approve SMS purchases');
    const req = await this.db.smsPurchaseRequest.findFirst({ where: { id } });
    if (!req) throw new NotFoundException('Request not found');
    if (req.status !== 'PENDING') throw new BadRequestException('This request has already been decided');
    const { count } = await this.db.smsPurchaseRequest.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: approve ? 'APPROVED' : 'REJECTED', decidedBy: user.id, decidedAt: new Date() },
    });
    if (!count) throw new ConflictException('This request has already been decided');
    if (approve) await this.addLedger(req.type, req.quantity, 'Purchase approved', req.id);
    await this.audit.log({ module: 'sms', entity: 'SmsPurchaseRequest', entityId: id, action: 'UPDATE', after: { status: approve ? 'APPROVED' : 'REJECTED' } });
    return { status: approve ? 'APPROVED' : 'REJECTED' };
  }
}

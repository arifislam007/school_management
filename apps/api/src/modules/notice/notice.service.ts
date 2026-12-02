import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Notice, Prisma } from '@prisma/client';
import type { noticeSchema, Paginated } from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { dateKey, dateOnly, dhakaDateString } from '../../common/dates';
import { paginated } from '../../common/pagination';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';

export const NOTICE_PDF_MAX_BYTES = 5 * 1024 * 1024;

const present = (n: Notice) => {
  const { pdfKey, ...rest } = n;
  return { ...rest, publishDate: dateKey(n.publishDate), hasPdf: Boolean(pdfKey) };
};

@Injectable()
export class NoticeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  async list(q: { page: number; pageSize: number; search?: string; audience?: string; published?: boolean }): Promise<Paginated<ReturnType<typeof present>>> {
    const where: Prisma.NoticeWhereInput = {
      ...(q.audience ? { audience: q.audience as never } : {}),
      ...(q.published !== undefined ? { isPublished: q.published } : {}),
      ...(q.search ? { OR: [{ title: { contains: q.search, mode: 'insensitive' } }, { heading: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.db.notice.findMany({ where, orderBy: [{ publishDate: 'desc' }, { serial: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.db.notice.count({ where }),
    ]);
    return paginated(rows.map(present), total, q);
  }

  async get(id: string) {
    const n = await this.prisma.db.notice.findFirst({ where: { id } });
    if (!n) throw new NotFoundException('Notice not found');
    return n;
  }

  async save(data: z.output<typeof noticeSchema>, id?: string) {
    if (data.audience === 'CLASS') {
      if (!data.classIds.length) throw new BadRequestException({ statusCode: 400, message: 'Validation failed', errors: { classIds: ['Choose at least one class'] } });
      const count = await this.prisma.db.classLevel.count({ where: { id: { in: data.classIds } } });
      if (count !== data.classIds.length) throw new BadRequestException('Unknown class');
    }
    const values = { ...data, classIds: data.audience === 'CLASS' ? data.classIds : [], publishDate: dateOnly(data.publishDate) };
    const before = id ? await this.get(id) : null;
    const row = id
      ? await this.prisma.db.notice.update({ where: { id }, data: values })
      : await this.prisma.db.notice.create({ data: { ...values, instituteId: RequestContext.requireInstituteId(), createdBy: RequestContext.get()?.userId } });
    await this.audit.log({ module: 'notice', entity: 'Notice', entityId: row.id, action: id ? 'UPDATE' : 'CREATE', before, after: row });
    return present(row);
  }

  async remove(id: string) {
    const before = await this.get(id);
    await this.prisma.db.notice.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log({ module: 'notice', entity: 'Notice', entityId: id, action: 'DELETE', before });
  }

  /** Attaches a PDF. The file must really be a PDF (checked by its first bytes, not the name). */
  async setPdf(id: string, file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Choose a PDF file');
    if (file.size > NOTICE_PDF_MAX_BYTES) throw new BadRequestException('The PDF must be 5 MB or smaller');
    if (file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BadRequestException('This file is not a PDF');
    const notice = await this.get(id);
    const key = await this.storage.save(`notices/${notice.instituteId}`, file.buffer, 'pdf');
    await this.prisma.db.notice.update({ where: { id }, data: { pdfKey: key } });
    await this.storage.remove(notice.pdfKey);
    await this.audit.log({ module: 'notice', entity: 'Notice', entityId: id, action: 'UPDATE', after: { pdf: 'uploaded' } });
    return { hasPdf: true };
  }

  async removePdf(id: string) {
    const notice = await this.get(id);
    await this.prisma.db.notice.update({ where: { id }, data: { pdfKey: null } });
    await this.storage.remove(notice.pdfKey);
  }

  async pdfKey(id: string, publicOnly: boolean): Promise<string> {
    const n = publicOnly ? await this.publicNotice(id) : await this.get(id);
    if (!n.pdfKey) throw new NotFoundException('This notice has no PDF');
    return n.pdfKey;
  }

  // ---------------------------------------------------------------- public board

  /**
   * Published notices for everyone (audience ALL) dated today or earlier. With one school per
   * deployment this is the first institute; for more schools it will be resolved from the domain.
   */
  private async publicInstituteId(): Promise<string> {
    const inst = await this.prisma.institute.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true } });
    if (!inst) throw new NotFoundException('No institute');
    return inst.id;
  }

  private publicWhere(instituteId: string): Prisma.NoticeWhereInput {
    return { instituteId, deletedAt: null, isPublished: true, audience: 'ALL', publishDate: { lte: dateOnly(dhakaDateString()) } };
  }

  async publicList(page: number, pageSize: number) {
    const where = this.publicWhere(await this.publicInstituteId());
    const [rows, total] = await Promise.all([
      this.prisma.notice.findMany({ where, orderBy: [{ publishDate: 'desc' }, { serial: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.notice.count({ where }),
    ]);
    return paginated(
      rows.map((n) => ({ id: n.id, title: n.title, heading: n.heading, body: n.body, publishDate: dateKey(n.publishDate), hasPdf: Boolean(n.pdfKey) })),
      total,
      { page, pageSize },
    );
  }

  private async publicNotice(id: string) {
    const n = await this.prisma.notice.findFirst({ where: { id, ...this.publicWhere(await this.publicInstituteId()) } });
    if (!n) throw new NotFoundException('Notice not found');
    return n;
  }

  /** Latest published notices for the dashboard. */
  async latest(limit = 5) {
    const rows = await this.prisma.db.notice.findMany({
      where: { isPublished: true, publishDate: { lte: dateOnly(dhakaDateString()) } },
      orderBy: [{ publishDate: 'desc' }, { serial: 'desc' }],
      take: limit,
    });
    return rows.map((n) => ({ id: n.id, title: n.title, publishDate: dateKey(n.publishDate) }));
  }
}

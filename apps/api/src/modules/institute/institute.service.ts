import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { InstituteInput } from '@school/shared';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';

export const LOGO_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};
export const LOGO_MAX_BYTES = 1024 * 1024;

@Injectable()
export class InstituteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async current() {
    const institute = await this.prisma.db.institute.findFirst();
    if (!institute) throw new NotFoundException('Institute profile not found');
    return institute;
  }

  /**
   * Public profile shown on the login page. With one school per deployment this is the
   * first institute; when more schools are hosted it will be resolved from the domain.
   */
  async publicProfile() {
    const institute = await this.prisma.institute.findFirst({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { name: true, nameBn: true, eiin: true, address: true, logoKey: true },
    });
    if (!institute) throw new NotFoundException('Institute profile not found');
    const { logoKey, ...rest } = institute;
    return { ...rest, hasLogo: Boolean(logoKey) };
  }

  async publicLogoKey(): Promise<string> {
    const institute = await this.prisma.institute.findFirst({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { logoKey: true },
    });
    if (!institute?.logoKey) throw new NotFoundException('No logo uploaded');
    return institute.logoKey;
  }

  async update(input: InstituteInput) {
    const before = await this.current();
    const after = await this.prisma.db.institute.update({ where: { id: before.id }, data: input });
    await this.audit.log({
      module: 'institute',
      entity: 'Institute',
      entityId: before.id,
      action: 'UPDATE',
      before,
      after,
    });
    return after;
  }

  async setLogo(file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Choose an image file');
    const ext = LOGO_TYPES[file.mimetype];
    if (!ext) throw new BadRequestException('Logo must be PNG, JPG or WEBP');
    if (file.size > LOGO_MAX_BYTES) throw new BadRequestException('Logo must be 1 MB or smaller');

    const before = await this.current();
    const key = await this.storage.save(`logos/${RequestContext.requireInstituteId()}`, file.buffer, ext);
    const after = await this.prisma.db.institute.update({ where: { id: before.id }, data: { logoKey: key } });
    await this.storage.remove(before.logoKey);
    await this.audit.log({
      module: 'institute',
      entity: 'Institute',
      entityId: before.id,
      action: 'UPDATE',
      before: { logoKey: before.logoKey },
      after: { logoKey: key },
    });
    return after;
  }
}

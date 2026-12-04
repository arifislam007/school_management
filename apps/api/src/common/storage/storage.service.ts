import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, type ReadStream } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Env } from '../../config/env';

const KEY_PATTERN = /^[a-z0-9-]+(\/[a-z0-9-]+)*\/[a-zA-Z0-9-]+\.[a-z0-9]+$/;

/**
 * Local-disk file storage. Files are addressed by a key like `logos/<institute>/<uuid>.png`.
 * Keep all file access behind this service so it can later be swapped for S3/MinIO.
 */
@Injectable()
export class StorageService {
  private readonly root: string;

  constructor(config: ConfigService<Env, true>) {
    this.root = path.resolve(config.get('STORAGE_DIR', { infer: true }));
  }

  async save(folder: string, buffer: Buffer, extension: string): Promise<string> {
    const key = `${folder}/${randomUUID()}.${extension.replace(/^\./, '').toLowerCase()}`;
    const file = this.resolve(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, buffer);
    return key;
  }

  open(key: string): ReadStream {
    const file = this.resolve(key);
    if (!existsSync(file)) throw new NotFoundException('File not found');
    return createReadStream(file);
  }

  async remove(key: string | null | undefined): Promise<void> {
    if (!key) return;
    await rm(this.resolve(key), { force: true });
  }

  /** Maps a key to an absolute path, refusing anything that could escape the storage root. */
  resolve(key: string): string {
    if (!KEY_PATTERN.test(key)) throw new BadRequestException('Invalid file key');
    const file = path.resolve(this.root, key);
    if (!file.startsWith(this.root + path.sep)) throw new BadRequestException('Invalid file key');
    return file;
  }
}

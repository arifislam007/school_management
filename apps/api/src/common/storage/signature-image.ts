import { BadRequestException } from '@nestjs/common';
import { sniffImage } from './image-type';

export const SIGNATURE_MAX_BYTES = 512 * 1024;
export const IMAGE_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** Checks an uploaded signature by its content and returns the file extension to store it with. */
export function signatureExtension(file: Express.Multer.File | undefined): string {
  if (!file) throw new BadRequestException('Choose an image file');
  if (file.size > SIGNATURE_MAX_BYTES) throw new BadRequestException('Signature must be 512 KB or smaller');
  const ext = sniffImage(file.buffer);
  if (!ext) throw new BadRequestException('Signature must be PNG, JPG or WEBP (a PNG with a transparent background looks best)');
  return ext;
}

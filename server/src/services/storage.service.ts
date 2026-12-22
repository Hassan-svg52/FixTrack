import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

const here = path.dirname(fileURLToPath(import.meta.url));
/** server/uploads, both from src/ (tsx) and dist/ (compiled). */
export const UPLOAD_DIR = path.resolve(here, '..', '..', 'uploads');

export const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const useCloudinary = Boolean(env.CLOUDINARY_URL);
if (useCloudinary) cloudinary.config({ secure: true }); // reads CLOUDINARY_URL

export interface StoredFile {
  url: string;
  storageKey: string;
}

/** Verifies the actual file signature, not just the client-supplied MIME type. */
function sniffImage(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

export function isValidImage(buf: Buffer): boolean {
  return sniffImage(buf) !== null;
}

/** Multer/Cloudinary-ready storage: Cloudinary when configured, local disk otherwise. */
export async function storeImage(buf: Buffer, folder: string): Promise<StoredFile> {
  const mime = sniffImage(buf);
  if (!mime) throw new Error('Unsupported image type');

  if (useCloudinary) {
    const result = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({ folder: `fixtrack/${folder}`, resource_type: 'image' }, (err, res) =>
        err || !res ? reject(err ?? new Error('Upload failed')) : resolve(res),
      );
      stream.end(buf);
    });
    return { url: result.secure_url, storageKey: `cloudinary:${result.public_id}` };
  }

  const name = `${crypto.randomUUID()}.${ALLOWED_IMAGE_TYPES[mime]}`;
  const dir = path.join(UPLOAD_DIR, folder);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), buf);
  return { url: `${env.API_URL.replace(/\/$/, '')}/uploads/${folder}/${name}`, storageKey: `local:${folder}/${name}` };
}

export async function removeStoredFile(storageKey: string): Promise<void> {
  try {
    if (storageKey.startsWith('cloudinary:')) {
      await cloudinary.uploader.destroy(storageKey.slice('cloudinary:'.length));
    } else if (storageKey.startsWith('local:')) {
      const rel = storageKey.slice('local:'.length);
      const full = path.resolve(UPLOAD_DIR, rel);
      if (full.startsWith(UPLOAD_DIR)) await fs.unlink(full);
    }
  } catch (err) {
    logger.warn({ err, storageKey }, 'Failed to remove stored file');
  }
}

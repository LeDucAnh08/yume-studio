import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

export const feedbackMediaDirectory = () =>
  path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '../../../../.data/package-media'), 'feedback');

export async function storeFeedbackImage(buffer: Buffer): Promise<string> {
  let output: Buffer;
  try {
    const image = sharp(buffer, { limitInputPixels: 24_000_000, animated: false });
    const metadata = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(metadata.format || '') || (metadata.pages || 1) > 1)
      throw new Error('unsupported');
    output = await image
      .rotate()
      .resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new Error('Ảnh không hợp lệ. Chỉ nhận ảnh JPEG, PNG hoặc WebP tĩnh.');
  }
  const id = `${randomUUID()}.webp`;
  await mkdir(feedbackMediaDirectory(), { recursive: true });
  await writeFile(path.join(feedbackMediaDirectory(), id), output, { flag: 'wx' });
  return id;
}

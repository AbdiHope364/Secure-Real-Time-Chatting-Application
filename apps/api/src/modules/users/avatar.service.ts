import { randomUUID } from 'node:crypto';
import { mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import sharp from 'sharp';

export const AVATAR_DIR = path.resolve('storage/avatars');

export const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1 },
});

export async function saveAvatar(buffer: Buffer): Promise<string> {
    const image = sharp(buffer, { limitInputPixels: 25_000_000 });
    const { format } = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(format ?? '')) {
        throw new Error('Unsupported image');
    }
    await mkdir(AVATAR_DIR, { recursive: true });
    const fileName = `${randomUUID()}.webp`;
    await image
        .rotate()
        .resize(512, 512, { fit: 'cover' })
        .webp()
        .toFile(path.join(AVATAR_DIR, fileName));
    return fileName;
}

export async function deleteAvatarFile(fileName?: string | null): Promise<void> {
    if (!fileName) return;
    try {
        await unlink(path.join(AVATAR_DIR, path.basename(fileName)));
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
}

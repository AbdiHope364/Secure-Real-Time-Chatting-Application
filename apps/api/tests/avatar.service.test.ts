import { unlink } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { expect, test } from 'vitest';
import { AVATAR_DIR, saveAvatar } from '../src/modules/users/avatar.service';

const picture = () =>
    sharp({ create: { width: 40, height: 40, channels: 3, background: 'red' } });

test('rejects a text file pretending to be a picture', async () => {
    await expect(saveAvatar(Buffer.from('not an image'))).rejects.toThrow();
});

test('rejects a GIF', async () => {
    const gif = await picture().gif().toBuffer();
    await expect(saveAvatar(gif)).rejects.toThrow('Unsupported image');
});

test('saves a clean 512x512 WebP without metadata', async () => {
    const jpeg = await picture()
        .withExif({ IFD0: { Copyright: 'private' } })
        .jpeg()
        .toBuffer();

    const fileName = await saveAvatar(jpeg);
    const filePath = path.join(AVATAR_DIR, fileName);
    const { readFile } = await import('node:fs/promises');
    const info = await sharp(await readFile(filePath)).metadata();
    await unlink(filePath);

    expect(info.format).toBe('webp');
    expect(info.width).toBe(512);
    expect(info.height).toBe(512);
    expect(info.exif).toBeUndefined();
});
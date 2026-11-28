import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { v2 as cloudinary } from 'cloudinary';
import { env, cloudinaryEnabled } from './env.js';
import { ApiError } from '../utils/ApiError.js';

if (cloudinaryEnabled) {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
    secure: true,
  });
}

const LOCAL_DIR = path.resolve('uploads');
const blobEnabled = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const EXT = { 'image/png': 'png', 'image/webp': 'webp' };

/** Where photos go: Cloudinary if configured, else Vercel Blob, else the local /uploads folder (development). */
export const photoStorage = cloudinaryEnabled ? 'cloudinary' : blobEnabled ? 'vercel-blob' : process.env.VERCEL ? 'none' : 'local';

/**
 * Store an uploaded image buffer. Returns { url, id }; `id` is what removeImage() needs later.
 */
export async function storeImage(buffer, mimetype, req) {
  if (photoStorage === 'cloudinary') {
    const result = await new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          { folder: 'peoplesync/employees', transformation: [{ width: 400, height: 400, crop: 'fill', gravity: 'face' }] },
          (err, res) => (err ? reject(err) : resolve(res)),
        )
        .end(buffer);
    });
    return { url: result.secure_url, id: result.public_id };
  }
  const name = `${crypto.randomUUID()}.${EXT[mimetype] || 'jpg'}`;
  if (photoStorage === 'vercel-blob') {
    const { put } = await import('@vercel/blob');
    const blob = await put(`peoplesync/employees/${name}`, buffer, { access: 'public', contentType: mimetype, cacheControlMaxAge: 31536000 });
    return { url: blob.url, id: `blob:${blob.url}` };
  }
  if (photoStorage === 'none') {
    // Serverless hosts have a read-only disk, so there is nowhere to keep the file
    throw new ApiError(503, 'Photo storage is not set up. Add the Cloudinary keys or connect a Vercel Blob store to the API project.');
  }
  fs.mkdirSync(LOCAL_DIR, { recursive: true });
  fs.writeFileSync(path.join(LOCAL_DIR, name), buffer);
  return { url: `${req.protocol}://${req.get('host')}/uploads/${name}`, id: `local:${name}` };
}

export async function removeImage(id) {
  if (!id) return;
  try {
    if (id.startsWith('local:')) fs.rmSync(path.join(LOCAL_DIR, id.slice(6)), { force: true });
    else if (id.startsWith('blob:')) { if (blobEnabled) { const { del } = await import('@vercel/blob'); await del(id.slice(5)); } }
    else if (cloudinaryEnabled) await cloudinary.uploader.destroy(id);
  } catch (e) {
    console.warn('[image] cleanup failed', e.message);
  }
}

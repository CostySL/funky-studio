import { protocol } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import * as crypto from 'crypto';
import { mediaCacheFile, sourcePath } from './media';

// Watermark images the user picked: vidmedia://wm/<id>
const images = new Map<string, string>();
export function registerImage(file: string): string | null {
  if (!fs.existsSync(file)) return null;
  const id = crypto.createHash('sha1').update(file.toLowerCase()).digest('hex').slice(0, 12);
  images.set(id, file);
  return `vidmedia://wm/${id}`;
}

// vidmedia://cache/<id>/<thumb.jpg|proxy.mp4>   -> generated files
// vidmedia://source/<id>                        -> the original file of a library item
// Only these two shapes are served, so the UI can never read arbitrary paths.

export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'vidmedia', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
  ]);
}

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.bmp': 'image/bmp',
};

function serveFile(file: string, req: Request): Response {
  const stat = fs.statSync(file);
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');

  if (range) {
    let start = range[1] ? Number(range[1]) : 0;
    let end = range[2] ? Number(range[2]) : stat.size - 1;
    if (!range[1] && range[2]) { start = Math.max(0, stat.size - Number(range[2])); end = stat.size - 1; } // suffix range
    end = Math.min(end, stat.size - 1);
    if (start > end || start >= stat.size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    }
    const body = Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream;
    return new Response(body, {
      status: 206,
      headers: {
        'Content-Type': type, 'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': String(end - start + 1),
      },
    });
  }
  const body = Readable.toWeb(fs.createReadStream(file)) as unknown as ReadableStream;
  return new Response(body, { headers: { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(stat.size) } });
}

export function registerHandler(): void {
  protocol.handle('vidmedia', req => {
    try {
      const u = new URL(req.url);
      let file: string | null = null;
      if (u.hostname === 'cache') {
        const [, id, name] = u.pathname.split('/');
        if (/^[a-f0-9]{12}$/.test(id ?? '') && ['thumb.jpg', 'proxy.mp4'].includes(name ?? '')) file = mediaCacheFile(id, name);
      } else if (u.hostname === 'wm') {
        file = images.get(u.pathname.slice(1)) ?? null;
      } else if (u.hostname === 'source') {
        file = sourcePath(u.pathname.slice(1));
      }
      if (!file || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
      return serveFile(file, req);
    } catch {
      return new Response('Error', { status: 500 });
    }
  });
}

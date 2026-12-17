// Streams uploaded MP3 files from R2 with HTTP Range support (browsers need it to seek and to start playback quickly).
import type { Env } from '../types';
import { apiError } from '../utils/http';

export const MEDIA_ID = /^trk_[a-f0-9]{8}$/;
export const mediaKey = (id: string) => `tracks/${id}.mp3`;
export const mediaUrl = (id: string) => `/api/media/${id}.mp3`;

function parseRange(header: string | null, size: number): { start: number; end: number } | 'invalid' | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return 'invalid';
  let start: number;
  let end: number;
  if (m[1] === '') { // suffix range: last N bytes
    const n = Number(m[2]);
    if (n === 0) return 'invalid';
    start = Math.max(0, size - n); end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return 'invalid';
  return { start, end };
}

export async function serveMedia(req: Request, env: Env, url: URL): Promise<Response> {
  const m = url.pathname.match(/^\/api\/media\/(trk_[a-f0-9]{8})\.mp3$/);
  if (!m || (req.method !== 'GET' && req.method !== 'HEAD')) return apiError(404, 'not_found', 'Unknown file.');
  if (!env.MUSIC) return apiError(404, 'not_found', 'Unknown file.');
  const key = mediaKey(m[1]);
  const head = await env.MUSIC.head(key);
  if (!head) return apiError(404, 'not_found', 'Unknown file.');
  const size = head.size;
  const range = parseRange(req.headers.get('Range'), size);
  const base: Record<string, string> = {
    'Content-Type': 'audio/mpeg',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  };
  if (range === 'invalid') return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
  if (req.method === 'HEAD') return new Response(null, { status: 200, headers: { ...base, 'Content-Length': String(size) } });
  const obj = range ? await env.MUSIC.get(key, { range: { offset: range.start, length: range.end - range.start + 1 } }) : await env.MUSIC.get(key);
  if (!obj || !('body' in obj) || !obj.body) return apiError(404, 'not_found', 'Unknown file.');
  if (range) return new Response(obj.body, { status: 206, headers: { ...base, 'Content-Length': String(range.end - range.start + 1), 'Content-Range': `bytes ${range.start}-${range.end}/${size}` } });
  return new Response(obj.body, { status: 200, headers: { ...base, 'Content-Length': String(size) } });
}

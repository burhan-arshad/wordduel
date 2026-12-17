import type { Settings } from '../game/settings';

export const AVATARS = ['fox', 'cat', 'owl', 'panda', 'lion', 'frog', 'robot', 'alien', 'ghost', 'dragon', 'penguin', 'octopus'] as const;
export type Avatar = (typeof AVATARS)[number];

const NICK_RE = /^[\p{L}\p{N}][\p{L}\p{N} _\-.]*$/u;

export function normalizeNickname(raw: unknown): string {
  return typeof raw === 'string' ? raw.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
}

export function validateNickname(raw: unknown, s: Pick<Settings, 'nicknameMinLength' | 'nicknameMaxLength' | 'blockedNicknameWords'>):
  { ok: true; value: string } | { ok: false; message: string } {
  const v = normalizeNickname(raw);
  if (v.length < s.nicknameMinLength || v.length > s.nicknameMaxLength)
    return { ok: false, message: `Nickname must be ${s.nicknameMinLength}-${s.nicknameMaxLength} characters.` };
  if (!NICK_RE.test(v)) return { ok: false, message: 'Nickname may use letters, numbers, spaces, _ - . only.' };
  const lower = v.toLowerCase();
  const blocked = s.blockedNicknameWords.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
  if (blocked.some((w) => lower.includes(w))) return { ok: false, message: 'That nickname is not allowed.' };
  return { ok: true, value: v };
}

export function validateAvatar(raw: unknown): Avatar | null {
  return typeof raw === 'string' && (AVATARS as readonly string[]).includes(raw) ? (raw as Avatar) : null;
}

export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{4,10}$/.test(c) ? c : null;
}

/** Extracts the 11-character video id from the usual YouTube link shapes (watch, youtu.be, embed, shorts, music.). */
export function parseYouTubeId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else { const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?]+)/); id = m ? m[1] : null; }
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}
export const youTubeUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** Optional player-chosen room code: 4-10 letters or digits. Empty = generate a random one. */
export function validateCustomCode(raw: unknown): { ok: true; value: string | null } | { ok: false; message: string } {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, message: 'Invalid room code.' };
  const c = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,10}$/.test(c)) return { ok: false, message: 'Custom codes need 4-10 letters or numbers (no spaces or symbols).' };
  return { ok: true, value: c };
}

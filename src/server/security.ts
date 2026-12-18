/**
 * Small security helpers: teacher session cookies, student tokens, join codes.
 * Uses only Web Crypto, so it runs in the Worker and in Node tests.
 */

const enc = new TextEncoder();

export const TEACHER_COOKIE = 'rg_teacher';
/** Teacher sessions last 12 hours: a school day. */
export const TEACHER_SESSION_MS = 12 * 60 * 60 * 1000;
/** The teacher password must be at least this long, or login is refused. */
export const MIN_PASSWORD_LENGTH = 12;

/** Join codes avoid letters and digits that look alike (0/O, 1/I/L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 4;

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compare two strings in time that does not depend on where they differ. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

async function hmacKey(password: string): Promise<CryptoKey> {
  // The signing key comes from the password, so changing the password logs everyone out.
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`review-games teacher session\n${password}`));
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** Cookie value: "<expires epoch ms>.<signature>". */
export async function signTeacherSession(password: string, expires: number): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(password), enc.encode(String(expires)));
  return `${expires}.${b64url(new Uint8Array(sig))}`;
}

export async function verifyTeacherSession(password: string, value: string | undefined, now: number): Promise<boolean> {
  if (!value || !password) return false;
  const m = /^(\d{10,16})\.([A-Za-z0-9_-]{20,})$/.exec(value);
  if (!m) return false;
  const expires = Number(m[1]);
  if (!(expires > now)) return false;
  const expected = await signTeacherSession(password, expires);
  return safeEqual(expected, value);
}

/** Random join code, e.g. "K7QF". */
export function newJoinCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  // 256 is not a multiple of the alphabet size; the slight bias is harmless for a join code.
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** Normalise a typed join code: upper case, no spaces. Returns null if it can't be a code. */
export function cleanJoinCode(input: string): string | null {
  const code = input.trim().toUpperCase().replace(/\s+/g, '');
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

/** Secret token a student's phone keeps to keep playing as themselves. */
export function newPlayerToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** Parse a Cookie header. */
export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export function teacherCookie(value: string, maxAgeSeconds: number, secure: boolean): string {
  return `${TEACHER_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

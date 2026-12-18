import { describe, expect, it } from 'vitest';
import { handleApi, type ApiEnv } from '../../src/server/api';
import { signTeacherSession } from '../../src/server/security';

// Routes that never reach the database, tested with a stand-in environment.
const PASSWORD = 'a-long-enough-password';
const URL_BASE = 'https://quiz.example';
const noDb = {} as D1Database;

function env(over: Partial<ApiEnv> = {}): ApiEnv {
  return { DB: noDb, TEACHER_PASSWORD: PASSWORD, ...over };
}
const call = (path: string, init: RequestInit & { env?: ApiEnv } = {}) =>
  handleApi(new Request(URL_BASE + path, init), { env: init.env ?? env(), getQuiz: async () => null, now: () => 1_800_000_000_000 });
const login = (password: string, e = env(), headers: Record<string, string> = { origin: URL_BASE }) =>
  call('/api/teacher/login', { method: 'POST', body: JSON.stringify({ password }), headers: { 'content-type': 'application/json', ...headers }, env: e });

describe('teacher login', () => {
  it('sets a secure, HttpOnly cookie for the right password', async () => {
    const r = await login(PASSWORD);
    expect(r.status).toBe(200);
    expect(r.headers.get('set-cookie')).toMatch(/^rg_teacher=\d+\.[\w-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200; Secure$/);
  });
  it('refuses a wrong password', async () => {
    expect((await login('not-the-password')).status).toBe(401);
  });
  it('refuses requests from other sites', async () => {
    expect((await login(PASSWORD, env(), {})).status).toBe(403);
    expect((await login(PASSWORD, env(), { origin: 'https://evil.example' })).status).toBe(403);
  });
  it('is closed when no password, or a short one, is set', async () => {
    expect((await login('', env({ TEACHER_PASSWORD: undefined }))).status).toBe(503);
    expect((await login('short', env({ TEACHER_PASSWORD: 'short' }))).status).toBe(503);
  });
  it('stops after too many attempts', async () => {
    const keys: string[] = [];
    let left = 2;
    const limiter = { limit: async ({ key }: { key: string }) => (keys.push(key), { success: left-- > 0 }) };
    const e = env({ LOGIN_LIMITER: limiter });
    expect((await login('wrong-one', e, { origin: URL_BASE, 'cf-connecting-ip': '203.0.113.9' })).status).toBe(401);
    expect((await login('wrong-two', e, { origin: URL_BASE, 'cf-connecting-ip': '203.0.113.9' })).status).toBe(401);
    expect((await login(PASSWORD, e, { origin: URL_BASE, 'cf-connecting-ip': '203.0.113.9' })).status).toBe(429);
    expect(keys).toEqual(['login:203.0.113.9', 'login:203.0.113.9', 'login:203.0.113.9']);
  });
});

describe('teacher routes', () => {
  it('need a valid, unexpired cookie', async () => {
    expect((await call('/api/teacher/me')).status).toBe(401);
    const good = await signTeacherSession(PASSWORD, 1_800_000_100_000);
    expect((await call('/api/teacher/me', { headers: { cookie: `rg_teacher=${good}` } })).status).toBe(200);
    const expired = await signTeacherSession(PASSWORD, 1_700_000_000_000);
    expect((await call('/api/teacher/me', { headers: { cookie: `rg_teacher=${expired}` } })).status).toBe(401);
    const otherPassword = await signTeacherSession('another-long-password', 1_800_000_100_000);
    expect((await call('/api/teacher/me', { headers: { cookie: `rg_teacher=${otherPassword}` } })).status).toBe(401);
  });
});

describe('routing', () => {
  it('answers unknown paths and methods clearly', async () => {
    expect((await call('/api/nope')).status).toBe(404);
    const r = await call('/api/teacher/login');
    expect(r.status).toBe(405);
    expect(r.headers.get('allow')).toBe('POST');
  });
  it('rejects codes that cannot exist before touching the database', async () => {
    expect((await call('/api/play/AB0D')).status).toBe(404);
  });
  it('never caches API answers', async () => {
    expect((await call('/api/nope')).headers.get('cache-control')).toBe('no-store');
  });
});

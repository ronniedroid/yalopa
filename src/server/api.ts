/**
 * The /api/* routes. Teacher routes need the teacher cookie; student routes
 * need the player's token (except looking up and joining a quiz).
 */
import type { Quiz } from '../lib/schema';
import {
  ApiFailure,
  allowRejoin,
  answer,
  createSession,
  dashboard,
  deleteSession,
  endSession,
  join,
  listSessions,
  playState,
  playerByToken,
  publicSession,
  removePlayer,
  requireSession,
  resultsCsvRows,
  validateNewSession,
} from './classquiz';
import {
  MIN_PASSWORD_LENGTH,
  TEACHER_COOKIE,
  TEACHER_SESSION_MS,
  cleanJoinCode,
  readCookie,
  safeEqual,
  signTeacherSession,
  teacherCookie,
  verifyTeacherSession,
} from './security';
import { csv } from './text';

export interface ApiEnv {
  DB: D1Database;
  TEACHER_PASSWORD?: string;
  LOGIN_LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

export interface ApiContext {
  env: ApiEnv;
  getQuiz: (id: string) => Promise<Quiz | null>;
  now?: () => number;
}

const MAX_BODY_BYTES = 8 * 1024;

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

const fail = (status: number, error: string, headers: Record<string, string> = {}) => json({ error }, status, headers);

async function readJson(request: Request): Promise<unknown> {
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) throw new ApiFailure(415, 'Send JSON.');
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new ApiFailure(413, 'Request too large.');
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiFailure(400, 'Send valid JSON.');
  }
}

/** Requests that change something must come from this site's own pages. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  return origin !== null && origin === new URL(request.url).origin;
}

function bearer(request: Request): string | null {
  const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(request.headers.get('authorization') ?? '');
  return m ? m[1]! : null;
}

function teacherPassword(env: ApiEnv): string | null {
  const p = env.TEACHER_PASSWORD ?? '';
  return p.length >= MIN_PASSWORD_LENGTH ? p : null;
}

async function isTeacher(request: Request, env: ApiEnv, now: number): Promise<boolean> {
  const password = teacherPassword(env);
  if (!password) return false;
  return verifyTeacherSession(password, readCookie(request.headers.get('cookie'), TEACHER_COOKIE), now);
}

type Handler = (args: { request: Request; ctx: ApiContext; params: string[]; now: number }) => Promise<Response>;
interface Route {
  method: string;
  path: RegExp;
  teacher: boolean;
  handler: Handler;
}

const CODE = '([A-Za-z0-9]{4})';

const routes: Route[] = [
  // ---------------- teacher
  {
    method: 'POST',
    path: /^\/api\/teacher\/login$/,
    teacher: false,
    async handler({ request, ctx, now }) {
      const password = teacherPassword(ctx.env);
      if (!password) return fail(503, `The teacher password is not set up (it needs at least ${MIN_PASSWORD_LENGTH} characters).`);
      const ip = request.headers.get('cf-connecting-ip') ?? 'local';
      const { success } = (await ctx.env.LOGIN_LIMITER?.limit({ key: `login:${ip}` })) ?? { success: true };
      if (!success) return fail(429, 'Too many attempts. Wait a minute and try again.');
      const body = (await readJson(request)) as { password?: unknown };
      if (typeof body?.password !== 'string' || !safeEqual(body.password, password)) return fail(401, 'Wrong password.');
      const expires = now + TEACHER_SESSION_MS;
      const cookie = teacherCookie(await signTeacherSession(password, expires), TEACHER_SESSION_MS / 1000, new URL(request.url).protocol === 'https:');
      return json({ ok: true }, 200, { 'set-cookie': cookie });
    },
  },
  {
    method: 'POST',
    path: /^\/api\/teacher\/logout$/,
    teacher: false,
    async handler({ request }) {
      return json({ ok: true }, 200, { 'set-cookie': teacherCookie('', 0, new URL(request.url).protocol === 'https:') });
    },
  },
  {
    method: 'GET',
    path: /^\/api\/teacher\/me$/,
    teacher: true,
    async handler() {
      return json({ ok: true });
    },
  },
  {
    method: 'GET',
    path: /^\/api\/teacher\/sessions$/,
    teacher: true,
    async handler({ ctx, now }) {
      return json(await listSessions(ctx.env.DB, now));
    },
  },
  {
    method: 'POST',
    path: /^\/api\/teacher\/sessions$/,
    teacher: true,
    async handler({ request, ctx, now }) {
      const body = (await readJson(request)) as { quizId?: unknown };
      const quizId = typeof body?.quizId === 'string' ? body.quizId : '';
      const quiz = /^[a-z0-9-]{1,100}$/.test(quizId) ? await ctx.getQuiz(quizId) : null;
      const s = validateNewSession(body, quiz);
      return json({ code: await createSession(ctx.env.DB, s, quiz!, now) }, 201);
    },
  },
  {
    method: 'GET',
    path: new RegExp(`^/api/teacher/sessions/${CODE}$`),
    teacher: true,
    async handler({ ctx, params, now }) {
      const s = await requireSession(ctx.env.DB, params[0]!, now);
      return json(await dashboard(ctx.env.DB, s, await ctx.getQuiz(s.quiz_id)));
    },
  },
  {
    method: 'DELETE',
    path: new RegExp(`^/api/teacher/sessions/${CODE}$`),
    teacher: true,
    async handler({ ctx, params, now }) {
      await deleteSession(ctx.env.DB, await requireSession(ctx.env.DB, params[0]!, now));
      return json({ ok: true });
    },
  },
  {
    method: 'POST',
    path: new RegExp(`^/api/teacher/sessions/${CODE}/end$`),
    teacher: true,
    async handler({ ctx, params, now }) {
      await endSession(ctx.env.DB, await requireSession(ctx.env.DB, params[0]!, now), now);
      return json({ ok: true });
    },
  },
  {
    method: 'GET',
    path: new RegExp(`^/api/teacher/sessions/${CODE}/results\\.csv$`),
    teacher: true,
    async handler({ ctx, params, now }) {
      const s = await requireSession(ctx.env.DB, params[0]!, now);
      const d = await dashboard(ctx.env.DB, s, await ctx.getQuiz(s.quiz_id));
      const date = new Date(s.created_at).toISOString().slice(0, 10);
      return new Response('\ufeff' + csv(resultsCsvRows(d)), {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="${s.quiz_id}-${date}-${s.code}.csv"`,
          'cache-control': 'no-store',
        },
      });
    },
  },
  {
    method: 'POST',
    path: new RegExp(`^/api/teacher/sessions/${CODE}/players/(\\d{1,12})/rejoin$`),
    teacher: true,
    async handler({ ctx, params, now }) {
      await allowRejoin(ctx.env.DB, await requireSession(ctx.env.DB, params[0]!, now), Number(params[1]));
      return json({ ok: true });
    },
  },
  {
    method: 'DELETE',
    path: new RegExp(`^/api/teacher/sessions/${CODE}/players/(\\d{1,12})$`),
    teacher: true,
    async handler({ ctx, params, now }) {
      await removePlayer(ctx.env.DB, await requireSession(ctx.env.DB, params[0]!, now), Number(params[1]));
      return json({ ok: true });
    },
  },

  // ---------------- students
  {
    method: 'GET',
    path: new RegExp(`^/api/play/${CODE}$`),
    teacher: false,
    async handler({ ctx, params, now }) {
      const s = await requireSession(ctx.env.DB, params[0]!, now);
      return json(publicSession(s, await ctx.getQuiz(s.quiz_id)));
    },
  },
  {
    method: 'POST',
    path: new RegExp(`^/api/play/${CODE}/join$`),
    teacher: false,
    async handler({ request, ctx, params, now }) {
      const s = await requireSession(ctx.env.DB, params[0]!, now);
      const body = (await readJson(request)) as { name?: unknown };
      const token = await join(ctx.env.DB, s, await ctx.getQuiz(s.quiz_id), body?.name, now);
      return json({ token }, 201);
    },
  },
  {
    method: 'GET',
    path: new RegExp(`^/api/play/${CODE}/state$`),
    teacher: false,
    async handler({ request, ctx, params, now }) {
      const s = await requireSession(ctx.env.DB, params[0]!, now);
      const p = await playerByToken(ctx.env.DB, s, bearer(request));
      return json(await playState(ctx.env.DB, s, p, now));
    },
  },
  {
    method: 'POST',
    path: new RegExp(`^/api/play/${CODE}/answer$`),
    teacher: false,
    async handler({ request, ctx, params, now }) {
      const s = await requireSession(ctx.env.DB, params[0]!, now);
      const p = await playerByToken(ctx.env.DB, s, bearer(request));
      return json(await answer(ctx.env.DB, s, p, await readJson(request), now));
    },
  },
];

export async function handleApi(request: Request, ctx: ApiContext): Promise<Response> {
  const now = (ctx.now ?? Date.now)();
  const url = new URL(request.url);
  // Join codes are typed in upper case, but accept any case in the URL.
  const path = url.pathname.replace(/\/+$/, '');
  const matches = routes.filter((r) => r.path.test(path));
  if (matches.length === 0) return fail(404, 'Not found.');
  const route = matches.find((r) => r.method === request.method);
  if (!route) return fail(405, 'Method not allowed.', { allow: matches.map((r) => r.method).join(', ') });

  if (request.method !== 'GET' && !sameOrigin(request)) return fail(403, 'Requests must come from this site.');
  if (route.teacher && !(await isTeacher(request, ctx.env, now))) return fail(401, 'Log in as the teacher first.');

  const params = route.path.exec(path)!.slice(1).map((p, i) => (i === 0 && /^[A-Za-z0-9]{4}$/.test(p) ? (cleanJoinCode(p) ?? '') : p));
  if (route.path.source.includes(CODE) && !params[0]) return fail(404, 'There is no quiz with that code.');

  try {
    return await route.handler({ request, ctx, params, now });
  } catch (e) {
    if (e instanceof ApiFailure) return fail(e.status, e.message);
    console.error(e);
    return fail(500, 'Something went wrong. Try again.');
  }
}

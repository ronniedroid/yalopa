import { readFileSync } from 'node:fs';
import type { APIRequestContext, Page } from '@playwright/test';

/** From .dev.vars.test, which test builds use. */
export const PASSWORD = readFileSync(new URL('../.dev.vars.test', import.meta.url), 'utf8').match(/TEACHER_PASSWORD=(.*)/)![1]!.trim();
export const BASE = 'http://localhost:8788';
const ORIGIN = { origin: BASE };

const quizzes = new Map<string, { questions: { q: string; code?: string; options: string[]; answer: number }[] }>();
function quiz(id: string) {
  if (!quizzes.has(id)) quizzes.set(id, JSON.parse(readFileSync(new URL(`../src/content/quizzes/${id}.json`, import.meta.url), 'utf8')));
  return quizzes.get(id)!;
}

/** The correct option's text for a question, from the quiz file. */
export function correctText(quizId: string, q: string, code?: string | null): string {
  const found = quiz(quizId).questions.find((x) => x.q === q && (x.code ?? null) === (code ?? null));
  if (!found) throw new Error(`question not found: ${q}`);
  return found.options[found.answer]!;
}

/** The correct option's index in a state from the API (options are shuffled per student). */
export function correctIndex(quizId: string, state: { q: string; code?: string; options: string[] }): number {
  return state.options.indexOf(correctText(quizId, state.q, state.code));
}

export async function login(request: APIRequestContext) {
  const r = await request.post('/api/teacher/login', { data: { password: PASSWORD }, headers: ORIGIN });
  if (!r.ok()) throw new Error(`login failed: ${r.status()}`);
}

export async function createSession(request: APIRequestContext, body: { quizId: string; topic?: string; count?: number; timer?: number }) {
  const r = await request.post('/api/teacher/sessions', { data: { topic: 'all', count: 0, timer: 0, ...body }, headers: ORIGIN });
  if (r.status() !== 201) throw new Error(`create failed: ${r.status()} ${await r.text()}`);
  return ((await r.json()) as { code: string }).code;
}

export async function join(request: APIRequestContext, code: string, name: string) {
  return request.post(`/api/play/${code}/join`, { data: { name }, headers: ORIGIN });
}

export async function joinToken(request: APIRequestContext, code: string, name: string) {
  const r = await join(request, code, name);
  if (r.status() !== 201) throw new Error(`join failed: ${r.status()} ${await r.text()}`);
  return ((await r.json()) as { token: string }).token;
}

export async function state(request: APIRequestContext, code: string, token: string) {
  const r = await request.get(`/api/play/${code}/state`, { headers: { authorization: `Bearer ${token}` } });
  return { status: r.status(), body: await r.json() };
}

export async function answer(request: APIRequestContext, code: string, token: string, i: number, choice: number) {
  const r = await request.post(`/api/play/${code}/answer`, { data: { i, choice }, headers: { ...ORIGIN, authorization: `Bearer ${token}` } });
  return { status: r.status(), body: await r.json() };
}

export async function teacherPost(request: APIRequestContext, path: string) {
  return request.post(path, { headers: ORIGIN });
}

export async function teacherDelete(request: APIRequestContext, path: string) {
  return request.delete(path, { headers: ORIGIN });
}

export async function dashboard(request: APIRequestContext, code: string) {
  const r = await request.get(`/api/teacher/sessions/${code}`);
  return r.json();
}

/** Answer the question on a /join/ page, right or wrong. */
export async function answerOnPage(page: Page, quizId: string, right: boolean) {
  await page.waitForTimeout(350); // the tap guard ignores taps in the first 300 ms
  const q = (await page.locator('.q').textContent())!;
  const code = await page.locator('.code').count() ? await page.locator('.code').textContent() : null;
  const correct = correctText(quizId, q, code);
  const texts = (await page.locator('.opt').allTextContents()).map((t) => t.slice(2));
  const k = right ? texts.indexOf(correct) : texts.findIndex((t) => t !== correct);
  await page.locator('.opt').nth(k).click();
}

import { expect, test } from '@playwright/test';
import { createSession, joinToken, login, state } from './server';

// Runs on its own after the other tests (see playwright.config.ts): a simulated run deletes every session.
test('the daily clean-up deletes quizzes older than 30 days', async ({ request }) => {
  await login(request);
  const code = await createSession(request, { quizId: 'week-08-cpp', count: 2 });
  const token = await joinToken(request, code, 'Ivy');
  const day = 24 * 60 * 60 * 1000;

  // Simulate the scheduled run 29 days from now: the quiz stays.
  expect((await request.get(`/cdn-cgi/local/scheduled?time=${Date.now() + 29 * day}`)).ok()).toBe(true);
  expect((await request.get(`/api/teacher/sessions/${code}`)).status()).toBe(200);

  // 31 days from now: it is gone, with its players.
  expect((await request.get(`/cdn-cgi/local/scheduled?time=${Date.now() + 31 * day}`)).ok()).toBe(true);
  await expect.poll(async () => (await request.get(`/api/teacher/sessions/${code}`)).status()).toBe(404);
  expect((await state(request, code, token)).status).toBe(404);
  expect((await request.get('/api/teacher/sessions')).ok()).toBe(true);
});

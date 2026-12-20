import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import {
  BASE, PASSWORD, answer, answerOnPage, correctIndex, createSession, dashboard, join, joinToken, login, state, teacherDelete, teacherPost,
} from './server';

const desktopOnly = () => test.skip(test.info().project.name !== 'desktop', 'API test: runs once');

test.describe('API', () => {
  test.beforeEach(desktopOnly);

  test('teacher routes need the password, and changes must come from the site', async ({ request }) => {
    expect((await request.get('/api/teacher/sessions')).status()).toBe(401);
    expect((await request.post('/api/teacher/login', { data: { password: 'wrong-password-123' }, headers: { origin: BASE } })).status()).toBe(401);
    expect((await request.post('/api/teacher/login', { data: { password: PASSWORD } })).status()).toBe(403); // no Origin header
    expect((await request.post('/api/teacher/login', { data: { password: PASSWORD }, headers: { origin: 'https://evil.example' } })).status()).toBe(403);
    await login(request);
    expect((await request.get('/api/teacher/sessions')).status()).toBe(200);
    expect((await request.post('/api/teacher/sessions', { data: { quizId: 'week-08-cpp' } })).status()).toBe(403);
    expect((await request.post('/api/teacher/sessions', { data: { quizId: 'nope' }, headers: { origin: BASE } })).status()).toBe(404);
    expect((await request.post('/api/teacher/sessions', { data: { quizId: 'week-08-cpp', timer: 7 }, headers: { origin: BASE } })).status()).toBe(400);
    await teacherPost(request, '/api/teacher/logout');
    expect((await request.get('/api/teacher/sessions')).status()).toBe(401);
  });

  test('students never receive answers or explanations before they finish', async ({ request }) => {
    await login(request);
    const code = await createSession(request, { quizId: 'week-08-cpp', count: 3 });
    const token = await joinToken(request, code, 'Ana');
    for (let i = 0; i < 3; i++) {
      const s = await state(request, code, token);
      expect(s.body.phase).toBe('question');
      expect(Object.keys(s.body).sort()).toEqual(expect.arrayContaining(['i', 'options', 'phase', 'q', 'questions', 'remainingMs', 'timer']));
      expect(JSON.stringify(s.body)).not.toMatch(/"answer"|"explain"/);
      await answer(request, code, token, i, 0);
    }
    const done = await state(request, code, token);
    expect(done.body.phase).toBe('done');
    expect(done.body.result.questions).toBe(3);
  });

  test('answers are marked on the server, and only the first answer to a question counts', async ({ request }) => {
    await login(request);
    const code = await createSession(request, { quizId: 'week-10-linux-units-1-3', count: 4 });
    const token = await joinToken(request, code, 'Ben');
    let s = (await state(request, code, token)).body;
    const right0 = correctIndex('week-10-linux-units-1-3', s);
    const after0 = (await answer(request, code, token, 0, right0)).body;
    expect(after0.i).toBe(1);
    // Sending question 0 again (a double tap or a retry) changes nothing.
    const again = (await answer(request, code, token, 0, (right0 + 1) % s.options.length)).body;
    expect(again.i).toBe(1);
    s = after0;
    s = (await answer(request, code, token, 1, (correctIndex('week-10-linux-units-1-3', s) + 1) % s.options.length)).body; // wrong
    s = (await answer(request, code, token, 2, correctIndex('week-10-linux-units-1-3', s))).body;
    const done = (await answer(request, code, token, 3, correctIndex('week-10-linux-units-1-3', s))).body;
    expect(done.phase).toBe('done');
    expect(done.result).toMatchObject({ name: 'Ben', correct: 3, answered: 4, questions: 4, score: 300 });
    expect(done.result.missed).toHaveLength(1);
    expect(done.result.missed[0].picked).not.toBe(done.result.missed[0].answer);

    const d = await dashboard(request, code);
    expect(d.players).toEqual([expect.objectContaining({ name: 'Ben', answered: 4, correct: 3, finished: true })]);
    expect(d.questions.reduce((t: number, q: { answered: number }) => t + q.answered, 0)).toBe(4);
    expect(d.questions[0].correct).toBe(0); // hardest first
  });

  test('rejects bad codes, names, tokens and answers', async ({ request }) => {
    await login(request);
    const code = await createSession(request, { quizId: 'week-08-cpp', count: 2 });
    expect((await request.get('/api/play/ZZZZ')).status()).toBe(404);
    expect((await request.get('/api/play/Z0Z0')).status()).toBe(404); // 0 is never used in codes
    expect((await request.get(`/api/play/${code.toLowerCase()}`)).status()).toBe(200);
    expect((await join(request, code, '   ')).status()).toBe(400);
    expect((await join(request, code, 'x'.repeat(41))).status()).toBe(400);
    const token = await joinToken(request, code, 'Dana');
    expect((await join(request, code, ' dana ')).status()).toBe(409);
    expect((await state(request, code, 'not-a-real-token-but-long-enough')).status).toBe(401);
    expect((await request.get(`/api/play/${code}/state`)).status()).toBe(401);
    await state(request, code, token);
    expect((await answer(request, code, token, 0, 9)).status).toBe(400);
    expect((await answer(request, code, token, 0, -2)).status).toBe(400);
    const notJson = await request.post(`/api/play/${code}/answer`, { data: 'i=0', headers: { origin: BASE, authorization: `Bearer ${token}`, 'content-type': 'text/plain' } });
    expect(notJson.status()).toBe(415);
  });

  test('the server enforces the timer', async ({ request }) => {
    test.slow();
    await login(request);
    const code = await createSession(request, { quizId: 'week-11-unit-4', count: 3, timer: 10 });
    const token = await joinToken(request, code, 'Eli');
    const first = (await state(request, code, token)).body;
    expect(first.remainingMs).toBeGreaterThan(8000);
    expect(first.remainingMs).toBeLessThanOrEqual(10000);
    await new Promise((r) => setTimeout(r, 12_500)); // 10 s + 2 s grace
    // A late answer counts as timed out, even if it is the right one.
    const second = (await answer(request, code, token, 0, correctIndex('week-11-unit-4', first))).body;
    expect(second.i).toBe(1);
    await new Promise((r) => setTimeout(r, 12_500));
    // A phone that went quiet: the next request moves past the expired question.
    expect((await state(request, code, token)).body.i).toBe(2);
    const d = await dashboard(request, code);
    expect(d.players[0]).toMatchObject({ answered: 2, correct: 0, timeouts: 2 });
  });

  test('an ended quiz takes no more answers', async ({ request }) => {
    await login(request);
    const code = await createSession(request, { quizId: 'week-08-cpp', count: 3 });
    const token = await joinToken(request, code, 'Fay');
    await state(request, code, token);
    expect((await teacherPost(request, `/api/teacher/sessions/${code}/end`)).status()).toBe(200);
    const after = (await answer(request, code, token, 0, 0)).body;
    expect(after).toMatchObject({ phase: 'done', ended: true, result: { answered: 0, questions: 3 } });
    expect((await join(request, code, 'Gil')).status()).toBe(410);
  });

  test('CSV export: quoted names, formulas defused', async ({ request }) => {
    await login(request);
    const code = await createSession(request, { quizId: 'week-08-cpp', count: 2 });
    await joinToken(request, code, '=cmd|calc');
    await joinToken(request, code, 'Smith, Jo');
    const res = await request.get(`/api/teacher/sessions/${code}/results.csv`);
    expect(res.headers()['content-type']).toContain('text/csv');
    expect(res.headers()['content-disposition']).toMatch(new RegExp(`attachment; filename="week-08-cpp-\\d{4}-\\d{2}-\\d{2}-${code}\\.csv"`));
    const text = await res.text();
    expect(text).toContain('Name,Correct,Answered,Questions,Score,Percent,Timed out,Finished');
    expect(text).toContain(`'=cmd|calc,0,0,2,0,0,0,no`);
    expect(text).toContain(`"Smith, Jo",0,0,2,0,0,0,no`);
  });

  test('deleting a quiz removes it and its results', async ({ request }) => {
    await login(request);
    const code = await createSession(request, { quizId: 'week-08-cpp', count: 2 });
    const token = await joinToken(request, code, 'Hana');
    expect((await teacherDelete(request, `/api/teacher/sessions/${code}`)).status()).toBe(200);
    expect((await request.get(`/api/teacher/sessions/${code}`)).status()).toBe(404);
    expect((await state(request, code, token)).status).toBe(404);
  });
});

test('class quiz from start to finish', async ({ page, browser }) => {
  const quizId = 'week-08-cpp';

  // The teacher starts a quiz from the review page, logging in on the way.
  await page.goto(`/${quizId}/`);
  await page.getByRole('button', { name: 'Set up quiz' }).click();
  await page.getByRole('button', { name: 'Start class quiz' }).click();
  await expect(page).toHaveURL(/\/teacher\/\?next=%2Fweek-08-cpp%2F/);
  await page.getByLabel('Password').fill('wrong password!!');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Wrong password.')).toBeVisible();
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(new RegExp(`/${quizId}/$`));
  await page.getByRole('button', { name: 'Set up quiz' }).click();
  await page.getByLabel('Topics').selectOption('variables');
  await expect(page.getByLabel('Questions')).toHaveValue('0'); // the topic has exactly 10: "All (10)"
  await page.getByRole('button', { name: 'Start class quiz' }).click();
  await expect(page).toHaveURL(/\/teacher\/session\/\?code=[A-Z0-9]{4}$/);
  const code = (await page.locator('#join-code').textContent())!.trim();
  await expect(page.getByText('Nobody has joined yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Show QR code' }).click();
  await expect(page.locator('#qr svg')).toBeVisible();
  await page.keyboard.press('Escape');

  // Sara types the code and gets everything right.
  const sara = await (await browser.newContext()).newPage();
  await sara.goto('/join/');
  await sara.getByLabel('Code from the board').fill(code.toLowerCase());
  await sara.getByRole('button', { name: 'Next' }).click();
  await expect(sara.getByText('10 questions · no time limit · Variables')).toBeVisible();
  await sara.getByLabel('Your name').fill('Sara');
  await sara.getByRole('button', { name: 'Start' }).click();
  for (let i = 1; i <= 10; i++) {
    await expect(sara.getByText(`Question ${i} of 10`)).toBeVisible();
    await answerOnPage(sara, quizId, true);
  }
  await expect(sara.getByRole('heading', { name: 'Well done, Sara!' })).toBeVisible();
  await expect(sara.getByRole('heading', { name: '1000 points' })).toBeVisible();
  await expect(sara.getByText('Perfect round!')).toBeVisible();

  // Omar scans the QR code (code in the link). Someone already took "sara".
  const omar = await (await browser.newContext()).newPage();
  await omar.goto(`/join/?code=${code}`);
  await omar.getByLabel('Your name').fill('sara');
  await omar.getByRole('button', { name: 'Start' }).click();
  await expect(omar.getByText('Someone with that name has already joined')).toBeVisible();
  await expect(omar.getByLabel('Your name')).toHaveValue('sara'); // what they typed is kept
  await omar.getByLabel('Your name').fill('Omar');
  await omar.getByRole('button', { name: 'Start' }).click();
  await answerOnPage(omar, quizId, false);
  await expect(omar.getByText('Question 2 of 10')).toBeVisible();
  await answerOnPage(omar, quizId, true);
  await expect(omar.getByText('Question 3 of 10')).toBeVisible();
  await answerOnPage(omar, quizId, true);
  await expect(omar.getByText('Question 4 of 10')).toBeVisible();

  // A refresh keeps Omar's place.
  await omar.reload();
  await expect(omar.getByText('Question 4 of 10')).toBeVisible();

  // The dashboard updates by itself.
  const rows = page.locator('tbody tr');
  await expect(page.locator('tr', { hasText: 'Sara' })).toContainText('10 / 10');
  await expect(page.locator('tr', { hasText: 'Sara' })).toContainText('Finished');
  await expect(page.locator('tr', { hasText: 'Omar' })).toContainText('3 / 10');
  await expect(page.locator('tr', { hasText: 'Omar' })).toContainText('Playing');
  await expect(page.locator('.stats')).toContainText('2joined');
  await expect(rows.first()).toBeVisible();

  // The teacher clicks the download button. A real click matters: it is a page visit, which the
  // assets layer used to answer with the 404 page before the Worker saw it.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download results (CSV)' }).click()]);
  expect(download.suggestedFilename()).toMatch(new RegExp(`^week-08-cpp-\\d{4}-\\d{2}-\\d{2}-${code}\\.csv$`));
  const csv = readFileSync((await download.path())!, 'utf8');
  expect(csv).toContain('Sara,10,10,10,1000,100,0,yes');
  expect(csv).toContain('Omar,2,3,10,200,20,0,no');

  // The teacher ends the quiz; Omar's next tap shows his results.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'End quiz' }).click();
  await expect(page.getByRole('heading', { name: 'Quiz ended' })).toBeVisible();
  await omar.waitForTimeout(350);
  await omar.locator('.opt').first().click();
  await expect(omar.getByText('Your teacher ended the quiz before you finished.')).toBeVisible();
  await expect(omar.getByText('2 of 10 correct')).toBeVisible();
  await expect(omar.getByText('Not answered').first()).toBeVisible();
});

test('a student can rejoin on another device only when the teacher allows it', async ({ page, browser, request }) => {
  test.skip(test.info().project.name !== 'desktop', 'runs once');
  await login(request);
  const code = await createSession(request, { quizId: 'week-09-unit-3', count: 5 });

  const phone1 = await (await browser.newContext()).newPage();
  await phone1.goto(`/join/?code=${code}`);
  await phone1.getByLabel('Your name').fill('Lana');
  await phone1.getByRole('button', { name: 'Start' }).click();
  await answerOnPage(phone1, 'week-09-unit-3', true);
  await expect(phone1.getByText('Question 2 of 5')).toBeVisible();

  // Her phone dies; on a borrowed phone the name is taken.
  const phone2 = await (await browser.newContext()).newPage();
  await phone2.goto(`/join/?code=${code}`);
  await phone2.getByLabel('Your name').fill('Lana');
  await phone2.getByRole('button', { name: 'Start' }).click();
  await expect(phone2.getByText('ask your teacher to let you rejoin')).toBeVisible();

  // The teacher lets her rejoin from the dashboard.
  await page.context().request.post('/api/teacher/login', { data: { password: PASSWORD }, headers: { origin: BASE } });
  await page.goto(`/teacher/session/?code=${code}`);
  page.once('dialog', (d) => d.accept());
  await page.locator('tr', { hasText: 'Lana' }).getByRole('button', { name: 'Let rejoin' }).click();
  await expect(page.locator('tr', { hasText: 'Lana' })).toContainText('Can rejoin');

  await phone2.getByRole('button', { name: 'Start' }).click();
  await expect(phone2.getByText('Question 2 of 5')).toBeVisible(); // keeps her progress

  // The old phone no longer works as Lana.
  await phone1.waitForTimeout(350);
  await phone1.locator('.opt').first().click();
  await expect(phone1.getByLabel('Your name')).toBeVisible();

  // Removing a player (e.g. a joke name) signs them out too.
  page.once('dialog', (d) => d.accept());
  await page.locator('tr', { hasText: 'Lana' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Nobody has joined yet.')).toBeVisible();
  await phone2.waitForTimeout(350);
  await phone2.locator('.opt').first().click();
  await expect(phone2.getByLabel('Your name')).toBeVisible();
});

test('every student gets their own order', async ({ request }) => {
  desktopOnly();
  await login(request);
  const code = await createSession(request, { quizId: 'mobile-technology-exam' });
  const firsts = new Set<string>();
  for (let k = 0; k < 4; k++) {
    const token = await joinToken(request, code, `S${k}`);
    const s = (await state(request, code, token)).body;
    firsts.add(s.q + s.options.join('|'));
  }
  expect(firsts.size).toBeGreaterThan(1);
});

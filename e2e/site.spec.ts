import { expect, test } from '@playwright/test';
import { answerCorrectly, answerWrongly } from './helpers';

test('home page lists every review, grouped by course', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Review games' })).toBeVisible();
  for (const course of ['C++', 'Linux (LPI)', 'Mobile Technology']) {
    await expect(page.getByRole('heading', { name: course, level: 2 })).toBeVisible();
  }
  await expect(page.locator('.quizzes a')).toHaveCount(6);
  await page.getByRole('link', { name: /C\+\+ Review/ }).click();
  await expect(page).toHaveURL(/\/week-08-cpp\/$/);
  await expect(page.getByRole('button', { name: 'Set up teams' })).toBeVisible();
});

test('unknown pages show the 404 page', async ({ page }) => {
  const res = await page.goto('/no-such-review/');
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('team game: turns, steals, scores and resume after refresh', async ({ page }) => {
  await page.goto('/week-08-cpp/');
  await page.getByRole('button', { name: 'Set up teams' }).click();
  await page.getByLabel('Teams').selectOption('2');
  await page.getByLabel('Questions').selectOption('10');
  await page.getByRole('button', { name: 'Start' }).click();

  await expect(page.getByText('Question 1 of 10')).toBeVisible();
  await expect(page.getByText('Team 1 to answer (100 points)')).toBeVisible();

  // Team 1 wrong → Team 2 steals and gets 50.
  await answerWrongly(page);
  await expect(page.getByText('Steal chance for Team 2 (50 points)')).toBeVisible();
  await expect(page.locator('.opt.dim')).toHaveCount(1);
  await answerCorrectly(page);
  await expect(page.getByRole('heading', { name: '✅ Team 2 scores 50!' })).toBeVisible();
  await page.getByRole('button', { name: 'Next question' }).click();

  // Question 2 is Team 2's turn: correct = 100.
  await expect(page.getByText('Team 2 to answer (100 points)')).toBeVisible();
  await answerCorrectly(page);
  await page.getByRole('button', { name: 'Next question' }).click();
  await expect(page.locator('.team').nth(1)).toContainText('150');

  // A refresh keeps the game.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Game in progress' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByText('Question 3 of 10')).toBeVisible();
  await expect(page.locator('.team').nth(1)).toContainText('150');

  // Both teams wrong → nobody scores.
  await answerWrongly(page);
  await answerWrongly(page);
  await expect(page.getByRole('heading', { name: '❌ Nobody got it.' })).toBeVisible();

  for (let i = 3; i < 10; i++) {
    await page.getByRole('button', { name: /Next question|See results/ }).click();
    await answerCorrectly(page);
  }
  await page.getByRole('button', { name: 'See results' }).click();
  await expect(page.getByRole('heading', { name: 'Final scores' })).toBeVisible();
  // Team 1 answers questions 3,5,7,9 (only 5,7,9 right) = 300; Team 2: 50+100 + questions 4,6,8,10 = 550.
  await expect(page.getByRole('heading', { name: /🥇 Team 2: 550 points/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /🥈 Team 1: 300 points/ })).toBeVisible();
});

test('team game timer: time out passes to the steal, then reveals', async ({ page }) => {
  await page.clock.install();
  await page.goto('/week-11-unit-4/');
  await page.getByRole('button', { name: 'Set up teams' }).click();
  await page.getByLabel('Teams').selectOption('2');
  await page.getByLabel('Timer per question').selectOption('10');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('10 s left')).toBeVisible();
  await page.clock.runFor(11_000);
  await expect(page.getByText('Steal chance for Team 2')).toBeVisible();
  await expect(page.getByText('9 s left')).toBeVisible(); // a fresh 10 s for the steal
  await page.clock.runFor(11_000);
  await expect(page.getByRole('heading', { name: '⏱ Time is up. Nobody got it.' })).toBeVisible();
});

test('class quiz: QR link, name required, flat 100 points, results survive refresh', async ({ page, browser }) => {
  await page.goto('/week-10-linux-units-1-3/');
  await page.getByRole('button', { name: 'Set up quiz' }).click();
  await page.getByLabel('Topics').selectOption('unit-2');
  await page.getByLabel('Questions').selectOption('10');
  await page.getByLabel('Timer per question').selectOption('Off');
  await page.getByRole('button', { name: 'Show QR code' }).click();
  await expect(page.locator('#qr svg')).toBeVisible();
  const shown = await page.locator('#qr .url').textContent();
  expect(shown).toMatch(/\/week-10-linux-units-1-3\/play\/\?class=1&topic=unit-2&n=10&t=0$/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#qr')).toHaveCount(0);

  // A student on their own phone.
  const student = await (await browser.newContext()).newPage();
  await student.goto(`http://${shown}`);
  await expect(student.getByText('10 questions · no time limit · Unit 2: The shell and command line')).toBeVisible();
  await student.getByRole('button', { name: 'Start' }).click();
  await expect(student.getByText('Type your name')).toBeVisible();
  await student.getByLabel('Your name').fill('Sara');
  await student.getByRole('button', { name: 'Start' }).click();

  await answerWrongly(student); // no explanation in class quiz mode
  await expect(student.getByText('Question 2 of 10')).toBeVisible();
  for (let i = 1; i < 10; i++) {
    await expect(student.getByText(`Question ${i + 1} of 10`)).toBeVisible();
    await answerCorrectly(student);
  }
  await expect(student.getByRole('heading', { name: 'Well done, Sara!' })).toBeVisible();
  await expect(student.getByRole('heading', { name: '900 points' })).toBeVisible();
  await expect(student.getByText('9 of 10 correct')).toBeVisible();
  await expect(student.locator('#result')).toHaveValue(/^Linux LPI Review \| Sara \| 900 pts \| 9\/10 correct \| /);
  await expect(student.getByRole('heading', { name: 'Review these' })).toBeVisible();
  await expect(student.locator('.card .badc')).toHaveCount(1);
  await expect(student.getByRole('button', { name: 'Play again' })).toHaveCount(0);

  // Refreshing can't restart the quiz.
  await student.reload();
  await expect(student.getByRole('heading', { name: '900 points' })).toBeVisible();
});

test('every phone gets its own question order', async ({ browser }) => {
  const url = '/mobile-technology-exam/play/?class=1&topic=all&n=0&t=0';
  const orders = [];
  for (let k = 0; k < 3; k++) {
    const p = await (await browser.newContext()).newPage();
    await p.goto(url);
    await p.getByLabel('Your name').fill(`S${k}`);
    await p.getByRole('button', { name: 'Start' }).click();
    orders.push(await p.locator('.q').textContent() + (await p.locator('.opt').allTextContents()).join('|'));
  }
  expect(new Set(orders).size).toBeGreaterThan(1);
});

test('a double tap does not answer the next question', async ({ page }) => {
  await page.clock.install();
  await page.goto('/week-09-unit-3/play/?class=1&topic=all&n=10&t=0');
  await page.getByLabel('Your name').fill('Ali');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.clock.runFor(500);
  const first = page.locator('.opt').first();
  const box = (await first.boundingBox())!;
  await page.mouse.click(box.x + 10, box.y + 10);
  await page.clock.runFor(460); // next question appears
  await page.mouse.click(box.x + 10, box.y + 10); // second tap lands on the new question straight away
  await page.clock.runFor(1000);
  await expect(page.getByText('Question 2 of 10')).toBeVisible();
});

test('class quiz timer: running out counts as wrong and moves on', async ({ page }) => {
  await page.clock.install();
  await page.goto('/week-07-units-1-2/play/?class=1&topic=all&n=10&t=10');
  await page.getByLabel('Your name').fill('Lana');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('Question 1 of 10')).toBeVisible();
  await page.clock.runFor(11_000);
  await expect(page.getByText('Question 2 of 10')).toBeVisible();
  await expect(page.getByText('9 s left')).toBeVisible(); // a fresh 10 s for question 2
});

test('practice: explanation after every answer, play again, continue after refresh', async ({ page }) => {
  await page.goto('/week-08-cpp/play/');
  await page.getByLabel('Your name').fill('Omar');
  await page.getByLabel('Topics').selectOption('variables');
  await page.getByRole('button', { name: 'Start' }).click();
  await answerCorrectly(page);
  await expect(page.getByRole('heading', { name: '✅ +100 points' })).toBeVisible();
  await page.getByRole('button', { name: 'Next question' }).click();
  await answerWrongly(page);
  await expect(page.getByRole('heading', { name: '❌ Not quite' })).toBeVisible();
  await expect(page.locator('.opt.right')).toHaveCount(1);
  await expect(page.locator('.opt.wrong')).toHaveCount(1);
  await page.getByRole('button', { name: 'Next question' }).click();

  await page.reload();
  await expect(page.getByText('You were on question 3')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Score 100')).toBeVisible();
});

test('practice links from the teacher page work', async ({ page }) => {
  await page.goto('/week-09-unit-3/');
  await expect(page.locator('#practice-link')).toHaveValue(/\/week-09-unit-3\/play\/$/);
  await page.getByRole('button', { name: 'QR' }).click();
  await expect(page.locator('#qr svg')).toBeVisible();
  await expect(page.getByText('This is a local address')).toBeVisible();
});

import { expect, test } from '@playwright/test';
import { answerCorrectly, answerWrongly } from './helpers';

test('home page lists every review, grouped by course', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Yalopa', level: 1 })).toBeVisible();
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
  // This topic has exactly 10 questions and no True/False ones, so a steal always has a wrong option left.
  await page.getByLabel('Topics').selectOption('variables');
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

test('practice quiz mode: a double tap does not answer the next question', async ({ page }) => {
  await page.clock.install();
  await page.goto('/week-09-unit-3/play/');
  await page.getByLabel('Mode').selectOption('quiz');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.clock.runFor(500);
  const first = page.locator('.opt').first();
  const box = (await first.boundingBox())!;
  await page.mouse.click(box.x + 10, box.y + 10);
  await page.clock.runFor(460); // next question appears
  await page.mouse.click(box.x + 10, box.y + 10); // second tap lands on the new question straight away
  await page.clock.runFor(1000);
  await expect(page.getByText('Question 2 of')).toBeVisible();
});

test('practice timer: running out counts as wrong and moves on', async ({ page }) => {
  await page.clock.install();
  await page.goto('/week-07-units-1-2/play/');
  await page.getByLabel('Mode').selectOption('quiz');
  await page.getByLabel('Timer per question').selectOption('10');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('Question 1 of')).toBeVisible();
  await page.clock.runFor(11_000);
  await expect(page.getByText('Question 2 of')).toBeVisible();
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
  await page.getByRole('button', { name: 'QR code for practice' }).click();
  await expect(page.locator('#qr svg')).toBeVisible();
  await expect(page.getByText('This is a local address')).toBeVisible();
});

test('home page links to joining and the teacher page', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Join a class quiz' }).click();
  await expect(page.getByLabel('Code from the board')).toBeVisible();
  await page.goto('/');
  await page.getByRole('link', { name: 'Teacher' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
});

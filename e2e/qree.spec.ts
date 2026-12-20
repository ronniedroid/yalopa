import { expect, test } from '@playwright/test';

test('Qree: flip, "not yet" comes back, keys, resume after refresh, tricky ones', async ({ page }) => {
  await page.goto('/week-08-cpp/qree/');
  await expect(page.getByRole('heading', { name: 'Qree' })).toBeVisible();
  await page.getByLabel('Topics').selectOption('variables'); // 10 cards
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('0 of 10 learned')).toBeVisible();

  // The answer is hidden until the card is flipped.
  await expect(page.getByRole('button', { name: 'I knew it' })).toHaveCount(0);
  const missed = (await page.locator('.face.front .big').textContent())!;
  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: 'Not yet' }).click();
  await expect(page.getByText('0 of 10 learned')).toBeVisible();

  // Keyboard: Space flips, → means "I knew it". The missed card comes back after 3 others.
  for (let i = 0; i < 3; i++) {
    await expect(page.locator('.face.front .big')).not.toHaveText(missed);
    await page.locator('body').press(' ');
    await page.keyboard.press('ArrowRight');
  }
  await expect(page.getByText('3 of 10 learned')).toBeVisible();
  await expect(page.locator('.face.front .big')).toHaveText(missed);
  await expect(page.locator('.face.front')).toContainText('Again');

  // A refresh keeps the place.
  await page.reload();
  await expect(page.getByText('You have learned 3 of 10 cards.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.face.front .big')).toHaveText(missed);

  for (let i = 0; i < 7; i++) {
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: 'I knew it' }).click();
  }
  await expect(page.getByRole('heading', { name: 'All 10 cards learned ✓' })).toBeVisible();
  await expect(page.getByText('9 of 10 on the first try.')).toBeVisible();
  await expect(page.getByText(missed)).toBeVisible();
  await expect(page.getByText('Not yet 1 time')).toBeVisible();

  await page.getByRole('button', { name: 'Study the tricky ones again' }).click();
  await expect(page.getByText('0 of 1 learned')).toBeVisible();
  await expect(page.locator('.face.front .big')).toHaveText(missed);
});

test('Qree is linked from the review and practice pages, and skips option-only questions', async ({ page }) => {
  await page.goto('/week-10-linux-units-1-3/');
  await expect(page.locator('#qree-link')).toHaveValue(/\/week-10-linux-units-1-3\/qree\/$/);
  await page.goto('/week-10-linux-units-1-3/play/');
  await page.getByRole('link', { name: 'Memorize with Qree flash cards' }).click();
  await expect(page).toHaveURL(/\/week-10-linux-units-1-3\/qree\/$/);
  // 51 questions, 4 marked "card": false.
  await expect(page.getByLabel('Topics')).toContainText('All topics (47)');
});

import type { Page } from '@playwright/test';

/** Text of the correct option for the question on screen, looked up in the page's own quiz data. */
export async function correctOption(page: Page): Promise<string> {
  return page.evaluate(() => {
    const quiz = JSON.parse(document.getElementById('quiz-data')!.textContent!);
    const text = document.querySelector('.q')!.textContent;
    const code = document.querySelector('.code')?.textContent;
    const q = quiz.questions.find((x: any) => x.q === text && (x.code ?? undefined) === (code ?? undefined));
    if (!q) throw new Error(`question not found: ${text}`);
    return q.options[q.answer];
  });
}

/** Button for an option with exactly this text. */
export function option(page: Page, text: string) {
  return page.locator('.opt').filter({ has: page.locator(':scope', { hasText: text }) }).filter({
    hasText: new RegExp(`^\\S\\s${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
  });
}

/** The game ignores taps in the first 300 ms after a question appears (double-tap guard), so wait like a person would. */
const settle = (page: Page) => page.waitForTimeout(350);

export async function answerCorrectly(page: Page) {
  await settle(page);
  const text = await correctOption(page);
  await option(page, text).click();
}

export async function answerWrongly(page: Page) {
  await settle(page);
  const right = await correctOption(page);
  const all = await page.locator('.opt:not([disabled])').allTextContents();
  const wrong = all.map((t) => t.slice(2)).find((t) => t !== right)!;
  await option(page, wrong).click();
}

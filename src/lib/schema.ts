import { z } from 'astro/zod';

/** One multiple-choice or true/false question. */
export const questionSchema = z
  .object({
    /** Key from the quiz's `topics`. Leave it out for mixed questions: they only appear under "All topics". */
    topic: z.string().optional(),
    /** The question text. */
    q: z.string().trim().min(1),
    /** Optional code snippet shown under the question. */
    code: z.string().optional(),
    /** 2 to 6 answer choices. Two-choice questions (True/False) keep their order; others are shuffled. */
    options: z.array(z.string().trim().min(1)).min(2).max(6),
    /** Index of the correct option, counting from 0. */
    answer: z.number().int().min(0),
    /** Shown after the question is answered. */
    explain: z.string().trim().min(1),
    /** false = leave this question out of the Qree flash cards (e.g. it only makes sense with its options). */
    card: z.literal(false).optional(),
  })
  .strict();

/** A Qree flash card written for the review: a prompt on the front, the answer on the back. */
export const cardSchema = z
  .object({
    /** Key from the quiz's `topics`. Leave it out for cards that only appear under "All topics". */
    topic: z.string().optional(),
    front: z.string().trim().min(1),
    /** Optional code snippet shown under the front. */
    code: z.string().optional(),
    back: z.string().trim().min(1),
  })
  .strict();

export const quizSchema = z
  .object({
    title: z.string().trim().min(1),
    subtitle: z.string().trim().optional(),
    /** Quizzes are grouped by course on the home page. */
    course: z.string().trim().min(1),
    /** Used to sort within a course. Quizzes without a week come last. */
    week: z.number().int().positive().optional(),
    /** Topic key → label shown in the topic filter, e.g. { "variables": "Variables" }. */
    topics: z.record(z.string().regex(/^[a-z0-9-]+$/, 'topic keys use lowercase letters, digits and hyphens'), z.string().trim().min(1)).default({}),
    questions: z.array(questionSchema).min(1),
    /** Extra Qree flash cards. The questions become cards too, so this is optional. */
    cards: z.array(cardSchema).default([]),
  })
  .strict()
  .superRefine((quiz, ctx) => {
    const seen = new Map<string, number>();
    quiz.questions.forEach((q, i) => {
      const at = (field: string) => ['questions', i, field];
      if (q.answer >= q.options.length) {
        ctx.addIssue({ code: 'custom', path: at('answer'), message: `answer is ${q.answer} but there are only ${q.options.length} options (counting from 0)` });
      }
      if (q.topic !== undefined && !(q.topic in quiz.topics)) {
        ctx.addIssue({ code: 'custom', path: at('topic'), message: `topic "${q.topic}" is not one of: ${Object.keys(quiz.topics).join(', ') || '(no topics defined)'}` });
      }
      if (new Set(q.options).size !== q.options.length) {
        ctx.addIssue({ code: 'custom', path: at('options'), message: 'two options have the same text' });
      }
      const key = `${q.q}\n${q.code ?? ''}`;
      const prev = seen.get(key);
      if (prev !== undefined) {
        ctx.addIssue({ code: 'custom', path: at('q'), message: `same question as questions[${prev}]` });
      } else seen.set(key, i);
    });
    const seenCards = new Map<string, number>();
    quiz.cards.forEach((c, i) => {
      if (c.topic !== undefined && !(c.topic in quiz.topics)) {
        ctx.addIssue({ code: 'custom', path: ['cards', i, 'topic'], message: `topic "${c.topic}" is not one of: ${Object.keys(quiz.topics).join(', ') || '(no topics defined)'}` });
      }
      const key = `${c.front}\n${c.code ?? ''}`;
      const prev = seenCards.get(key);
      if (prev !== undefined) {
        ctx.addIssue({ code: 'custom', path: ['cards', i, 'front'], message: `same card as cards[${prev}]` });
      } else seenCards.set(key, i);
    });
    for (const key of Object.keys(quiz.topics)) {
      if (!quiz.questions.some((q) => q.topic === key) && !quiz.cards.some((c) => c.topic === key)) {
        ctx.addIssue({ code: 'custom', path: ['topics', key], message: `topic "${key}" has no questions or cards` });
      }
    }
  });

export type Question = z.infer<typeof questionSchema>;
export type FlashCard = z.infer<typeof cardSchema>;
export type Quiz = z.infer<typeof quizSchema>;

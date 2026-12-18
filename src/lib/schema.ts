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
    for (const key of Object.keys(quiz.topics)) {
      if (!quiz.questions.some((q) => q.topic === key)) {
        ctx.addIssue({ code: 'custom', path: ['topics', key], message: `topic "${key}" has no questions` });
      }
    }
  });

export type Question = z.infer<typeof questionSchema>;
export type Quiz = z.infer<typeof quizSchema>;

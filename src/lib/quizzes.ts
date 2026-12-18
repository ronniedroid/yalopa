import { getCollection, type CollectionEntry } from 'astro:content';

export type QuizEntry = CollectionEntry<'quizzes'>;

/** All quizzes, sorted by course, then week (quizzes without a week last), then title. */
export async function allQuizzes(): Promise<QuizEntry[]> {
  const list = await getCollection('quizzes');
  return list.sort(
    (a, b) =>
      a.data.course.localeCompare(b.data.course) ||
      (a.data.week ?? Infinity) - (b.data.week ?? Infinity) ||
      a.data.title.localeCompare(b.data.title),
  );
}

/** JSON for embedding in a <script type="application/json"> tag. */
export function embedJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

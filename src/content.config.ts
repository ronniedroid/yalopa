import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { quizSchema } from './lib/schema';

/** Every JSON file in src/content/quizzes becomes a review page at /<file name>/. */
const quizzes = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/quizzes' }),
  schema: quizSchema,
});

export const collections = { quizzes };

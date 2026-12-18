import type { APIRoute } from 'astro';
import { getEntry } from 'astro:content';
import { env } from 'cloudflare:workers';
import { handleApi } from '../../server/api';

export const prerender = false;

const getQuiz = async (id: string) => (await getEntry('quizzes', id))?.data ?? null;

export const ALL: APIRoute = ({ request }) => handleApi(request, { env, getQuiz });

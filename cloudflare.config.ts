import { bindings, defineConfig, triggers } from 'cf/config';

/**
 * The production D1 database ID. The first `npm run deploy` creates the database;
 * then run `npx cf d1 list`, paste its ID here, and apply the migrations (see README).
 */
export const PRODUCTION_DB_ID: string | undefined = 'd3c86ed2-118a-4df2-a5e1-23bc5f9b641b';

/** Local development and tests use a fixed local database ID so `npm run db:local` can apply migrations to it. */
export const LOCAL_DB_ID = '00000000-0000-4000-8000-000000000000';

export default defineConfig((ctx) => ({
  worker: {
    name: 'yalopa',
    compatibilityDate: '2026-12-01',
    // Astro's request handler plus a daily clean-up of old class quiz results.
    entrypoint: './src/worker.ts',
    assets: {
      notFoundHandling: '404-page',
      // Without this, a link to the API (the CSV download) is a page visit that matches no file,
      // so the assets layer answers with the 404 page and the Worker never sees it.
      runWorkerFirst: ['/api/*'],
    },
    triggers: [
      // Every day at 03:00 UTC: delete class quiz sessions older than 30 days.
      triggers.scheduled({ schedule: '0 3 * * *' }),
    ],
    env: {
      // Class quiz sessions, players and answers. Created on first deploy.
      DB: bindings.d1({ name: 'review-games', id: ctx.mode === 'production' ? PRODUCTION_DB_ID : LOCAL_DB_ID }),
      // Password for the teacher pages. Set it with:
      //   npx cf workers secrets update TEACHER_PASSWORD --worker yalopa
      // For local development, put TEACHER_PASSWORD=... in .dev.vars
      TEACHER_PASSWORD: bindings.secret(),
      // At most 10 teacher login attempts per minute from one address
      // (more in test builds, where every test logs in from the same address).
      LOGIN_LIMITER: bindings.rateLimit({ namespace: '1001', simple: { limit: ctx.mode === 'test' ? 200 : 10, period: 60 } }),
    },
  },
}));

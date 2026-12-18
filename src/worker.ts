import { handle } from '@astrojs/cloudflare/handler';
import { deleteOldSessions } from './server/cleanup';

export default {
  fetch: handle,
  // Runs daily (see cloudflare.config.ts). Uses the trigger's time, so a test can simulate a later day.
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(deleteOldSessions(env.DB, controller.scheduledTime));
  },
} satisfies ExportedHandler<Env>;

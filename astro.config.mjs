// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  // Pages are static unless they opt out with `export const prerender = false`.
  output: 'static',
  // Not used; turning it off stops the adapter from creating a KV store for it.
  session: false,
  // No images on this site, so no Cloudflare Images binding either.
  adapter: cloudflare({ imageService: 'passthrough' }),
});

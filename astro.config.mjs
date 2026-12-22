import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';

export default defineConfig({
  output: 'server',
  adapter: vercel(),
  // Carga sus .wasm por ruta relativa: no se puede meter dentro del bundle.
  vite: { ssr: { external: ['@vercel/og'] } },
});

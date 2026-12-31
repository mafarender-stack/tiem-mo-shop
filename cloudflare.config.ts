import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'ain-korea',
    entrypoint,
    compatibilityDate: '2026-12-31',
    observability: {
      enabled: true,
      logs: { enabled: true },
      traces: { enabled: true, headSamplingRate: 0.05 },
      issues: { enabled: true },
    },
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*', '/qr-order', '/robots.txt', '/sitemap.xml', '/health/ready'],
    },
    env: {
      ASSETS: bindings.assets(),
      RENDER_ORIGIN: bindings.text('https://ain-korea.onrender.com'),
      CF_ORIGIN_SECRET: bindings.secret({ required: false }),
    },
  },
});

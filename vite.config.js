import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function resolveBuildVersion() {
  const envSha = (process.env.GITHUB_SHA || '').trim().slice(0, 7);
  if (envSha) return envSha;
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  }
}

const BUILD_SHA = resolveBuildVersion();
const BUILD_STAMP = `${BUILD_SHA}-${Date.now().toString(36)}`;
const BUILD_TIME = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;

function stampServiceWorkerPlugin() {
  return {
    name: 'stamp-service-worker',
    writeBundle(options) {
      const outDir = options.dir || 'dist';
      const swPath = path.resolve(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;
      const content = fs.readFileSync(swPath, 'utf8');
      const stamped = content.replace(/__SW_CACHE_VERSION__/g, `splitledger-${BUILD_STAMP}`);
      fs.writeFileSync(swPath, stamped, 'utf8');
    },
  };
}

function relaxDevCspPlugin() {
  return {
    name: 'relax-dev-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(
        /content="default-src 'self';[^"]*"/,
        'content="default-src \'self\'; script-src \'self\' \'unsafe-inline\' \'unsafe-eval\'; style-src \'self\' \'unsafe-inline\' https://fonts.googleapis.com; font-src \'self\' https://fonts.gstatic.com; img-src \'self\' data: blob:; connect-src \'self\' ws: wss: http: https:; worker-src \'self\'; manifest-src \'self\'; object-src \'none\'; base-uri \'self\'; form-action \'self\'"',
      );
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [relaxDevCspPlugin(), react(), stampServiceWorkerPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(BUILD_SHA),
    __APP_BUILD_TIME__: JSON.stringify(BUILD_TIME),
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});

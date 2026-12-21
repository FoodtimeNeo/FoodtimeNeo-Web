import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
import { developmentProxyTarget } from './scripts/dev/proxy-target.js';
import { productionCsp } from './scripts/security/policy.js';
import {
  createBuildMetadata,
  writeBuildMetadata,
} from './scripts/deploy/build-metadata.js';

function currentBuildId() {
  try {
    const commit = execSync('git rev-parse --short HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
    const dirty = execSync('git status --porcelain', {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
    return dirty ? `${commit}-dirty` : commit;
  } catch {
    return Date.now().toString(36);
  }
}

/** Emits version.json so clients can detect a newer deployment and hard-reload. */
function versionAsset(id) {
  return {
    name: 'foodtime-version-asset',
    apply: 'build',
    generateBundle(_options, bundle) {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(createBuildMetadata(id, bundle)),
      });
    },
    async writeBundle(options, bundle) {
      await writeBuildMetadata(id, options.dir, bundle);
    },
  };
}

/** Keep the first paint in sync with the saved theme, using the immutable asset cache. */
function productionAppearance() {
  return {
    name: 'foodtime-production-appearance',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const html = bundle['index.html'];
        const initialTheme = '<script src="/appearance-init.js"></script>';
        const markup = html?.type === 'asset' ? String(html.source) : '';
        if (!markup.includes(initialTheme)) {
          throw new Error('Appearance script is missing from the HTML entry');
        }
        const moduleScript =
          /^[ \t]*(<script type="module" crossorigin src="\/assets\/[^"\r\n]+\.js"><\/script>)\r?\n/m.exec(
            markup,
          );
        if (!moduleScript) {
          throw new Error('Application module is missing from the HTML entry');
        }
        const source = readFileSync(
          new URL('./public/appearance-init.js', import.meta.url),
        );
        const hash = createHash('sha256').update(source).digest('hex');
        const fileName = `assets/appearance-init-${hash.slice(0, 16)}.js`;
        this.emitFile({ type: 'asset', fileName, source });
        // The module can download before the theme script finishes. It still runs after parsing.
        html.source = markup
          .replace(moduleScript[0], '')
          .replace(
            initialTheme,
            `${moduleScript[1]}\n    <script src="/${fileName}"></script>`,
          );
      },
    },
  };
}

function createProxyAgent(target) {
  const isHttps = target.startsWith('https:');
  const AgentClass = isHttps ? https.Agent : http.Agent;
  return new AgentClass({
    keepAlive: true,
    keepAliveMsecs: 30000,
    maxSockets: 50,
    rejectUnauthorized: true,
  });
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  let proxyTarget = developmentProxyTarget(env.VITE_API_PROXY_TARGET);
  if (proxyTarget === 'http://154.9.252.201') {
    proxyTarget = 'https://154.9.252.201';
  }

  const buildId = currentBuildId();
  return {
    define: { 'import.meta.env.VITE_BUILD_ID': JSON.stringify(buildId) },
    plugins: [
      vue(),
      productionCsp(),
      productionAppearance(),
      versionAsset(buildId),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      host: 'localhost',
      strictPort: true,
      cors: false,
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
          secure: true,
          ws: true,
          agent: createProxyAgent(proxyTarget),
          configure: (proxy) => {
            proxy.on('proxyRes', (proxyRes) => {
              const sc = proxyRes.headers['set-cookie'];
              if (sc) {
                proxyRes.headers['set-cookie'] = sc.map((c) =>
                  c.replace(/;\s*Secure/gi, ''),
                );
              }
            });
          },
        },
      },
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.spec.js', 'scripts/**/*.spec.js'],
    },
  };
});

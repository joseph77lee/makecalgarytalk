/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import react from '@vitejs/plugin-react';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Dev server only: saves the build map pictures printed at `?pictures` (requirement v1.48 §7.6a)
 * into public/. Only `places/<key>.png` paths are accepted.
 */
function savePictures(): Plugin {
  const allowed = /^places\/[a-z0-9.-]+\.png$/;
  return {
    name: 'save-pictures',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/save-picture', (req, res) => {
        let body = '';
        req.on('data', (c: Buffer) => (body += c.toString()));
        req.on('end', () => {
          try {
            const { path, dataUrl } = JSON.parse(body) as { path: string; dataUrl: string };
            if (req.method !== 'POST' || !allowed.test(path)) throw new Error(`refused: ${path}`);
            const out = resolve(__dirname, 'public', path);
            mkdirSync(dirname(out), { recursive: true });
            writeFileSync(out, Buffer.from(dataUrl.split(',')[1] ?? '', 'base64'));
            res.end('ok');
          } catch (e) {
            res.statusCode = 400;
            res.end(String(e));
          }
        });
      });
    },
  };
}

/**
 * Dev server only: the island anchor review tool (`?anchors`, PLAN M34). Reads the anchors, the
 * boundaries and the review list; a save writes supabase/data/community_anchors_override.json,
 * rebuilds that community's anchors (from the cached OpenStreetMap answers) and its preview plan
 * (public/islands-proto/). The stored plans are not touched.
 */
function anchorReview(): Plugin {
  const data = resolve(__dirname, '..', 'supabase', 'data');
  const read = (name: string) => JSON.parse(readFileSync(resolve(data, name), 'utf8'));
  type Res = { setHeader: (k: string, v: string) => void; end: (b: string) => void; statusCode: number };
  const send = (res: Res, body: unknown, status = 200) => {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(body));
  };
  return {
    name: 'anchor-review',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/anchors', (req, res) => {
        try {
          const url = new URL(req.url ?? '/', 'http://x');
          const anchors = read('community_anchors.json').communities as Record<string, { review: string[]; reviewed?: boolean }>;
          if (req.method === 'GET' && url.pathname === '/list') {
            const names = new Map(
              readFileSync(resolve(data, 'calgary_communities.csv'), 'utf8')
                .split('\n')
                .slice(1)
                .filter(Boolean)
                .map((l) => [l.split(',')[0], l.split(',')[2]] as const),
            );
            const steps = read('build_map.json').steps as { community?: string; key: string }[];
            const unique = new Set(steps.filter((s) => s.community && s.key.startsWith('landmark.')).map((s) => s.community));
            send(res, Object.entries(anchors).map(([code, a]) => ({ code, name: names.get(code) ?? code, review: a.review, reviewed: Boolean(a.reviewed), priority: unique.has(code) })));
            return;
          }
          if (req.method === 'GET' && url.pathname === '/one') {
            const code = url.searchParams.get('code') ?? '';
            if (!anchors[code]) throw new Error(`unknown community ${code}`);
            const file = resolve(data, 'community_anchors_override.json');
            const override = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')).communities[code] ?? null) : null;
            send(res, { code, anchors: anchors[code], override, boundary: read('calgary_boundaries.json').communities[code] });
            return;
          }
          if (req.method === 'POST' && url.pathname === '/save') {
            let body = '';
            req.on('data', (c: Buffer) => (body += c.toString()));
            req.on('end', () => {
              try {
                const { code, change } = JSON.parse(body) as { code: string; change: Record<string, unknown> };
                if (!/^[A-Z0-9]{3}$/.test(code) || !anchors[code]) throw new Error(`unknown community ${code}`);
                const file = resolve(data, 'community_anchors_override.json');
                const doc = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { about: '', communities: {} };
                const allowed = ['centre', 'places', 'drop', 'reviewed'];
                doc.communities[code] = { ...(doc.communities[code] ?? {}), ...Object.fromEntries(Object.entries(change).filter(([k]) => allowed.includes(k))) };
                writeFileSync(file, JSON.stringify(doc, null, 1) + '\n');
                const cache = resolve(data, '.overpass_cache.json');
                const log =
                  execFileSync('python3', ['-I', resolve(data, 'build_anchors.py'), '--cache', cache, code], { encoding: 'utf8' }) +
                  execFileSync('python3', ['-I', resolve(__dirname, 'scripts', 'island_plans.py'), '--proto', code], { encoding: 'utf8' });
                send(res, { ok: true, log });
              } catch (e) {
                send(res, { ok: false, error: String(e) }, 400);
              }
            });
            return;
          }
          send(res, { error: 'not found' }, 404);
        } catch (e) {
          send(res, { error: String(e) }, 400);
        }
      });
    },
  };
}

// `npm run dev:phone` (mode "phone", dev only): HTTPS with a self-signed certificate on the local
// network so a phone on the same Wi-Fi can use its GPS (browsers allow location only on https).
// Supabase is reached through this server (/supabase → local API; the npm script sets
// VITE_SUPABASE_URL=/supabase), so the page stays https.
const LOCAL_SUPABASE = 'http://127.0.0.1:55421';

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), savePictures(), anchorReview(),...(mode === 'phone' ? [basicSsl()] : [])],
  server: {
    // The building tree is shared data in supabase/data (single source with the gamecore seed).
    fs: { allow: ['..'] },
    ...(mode === 'phone'
      ? {
          host: true,
          proxy: { '/supabase': { target: LOCAL_SUPABASE, changeOrigin: true, rewrite: (path: string) => path.replace(/^\/supabase/, '') } },
        }
      : {}),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
}));

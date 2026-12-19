import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

function serveLocalDir(
  mountPrefix: string,
  dirPath: string,
  server: { middlewares: { use: (prefix: string, fn: (req: any, res: any, next: () => void) => void) => void } },
): void {
  const root = path.resolve(dirPath);
  server.middlewares.use(mountPrefix, (req, res, next) => {
    const cleanUrl = (req.url ?? '').split('?')[0];
    const safeRel = path.normalize(cleanUrl).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.join(root, safeRel);
    if (!fullPath.startsWith(root) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      next();
      return;
    }
    if (fullPath.endsWith('.json')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    } else if (fullPath.endsWith('.png')) {
      res.setHeader('Content-Type', 'image/png');
    } else if (fullPath.endsWith('.glb')) {
      res.setHeader('Content-Type', 'model/gltf-binary');
    } else if (fullPath.endsWith('.mp3')) {
      res.setHeader('Content-Type', 'audio/mpeg');
    } else if (fullPath.endsWith('.otf')) {
      res.setHeader('Content-Type', 'font/otf');
    } else if (fullPath.endsWith('.ttf')) {
      res.setHeader('Content-Type', 'font/ttf');
    }
    res.setHeader('Cache-Control', 'public, max-age=3600');
    fs.createReadStream(fullPath).pipe(res);
  });
}

function localAssetPackPlugin(): Plugin {
  return {
    name: 'local-asset-pack-bridge',
    // Keep the compiled game playable on a static server without the development middleware.
    writeBundle(options) {
      if (!options.dir) return;
      const sources = [
        ['local-assets', '../asset_pack/assets', ['scene', 'grading', 'profile_pictures', 'font', 'image']],
        ['local-converted', '../local_converted', ['models', 'anims', 'audio', 'ui']],
      ] as const;
      for (const [prefix, directory, folders] of sources) {
        for (const folder of folders) {
          fs.cpSync(path.resolve(__dirname, directory, folder), path.join(options.dir, prefix, folder), {
            recursive: true,
            filter: file => !path.basename(file).startsWith('.'),
          });
        }
      }
    },
    configureServer(server) {
      serveLocalDir('/local-assets', path.resolve(__dirname, '../asset_pack/assets'), server);
      serveLocalDir('/local-converted', path.resolve(__dirname, '../local_converted'), server);
    },
  };
}

// Online battles only pair clients built from the same code (lockstep needs identical simulations).
const buildId = process.env.BUILD_ID || new Date().toISOString().replace(/\D/g, '').slice(0, 14);
// Local online server (server/index.mjs) behind the dev and preview servers.
const onlineProxy = {
  '/ws': { target: process.env.ONLINE_SERVER ?? 'ws://127.0.0.1:8787', ws: true },
  '/api/health': { target: (process.env.ONLINE_SERVER ?? 'ws://127.0.0.1:8787').replace(/^ws/, 'http') },
};

export default defineConfig(({ command }) => ({
  base: './',
  define: {
    __BUILD_ID__: JSON.stringify(command === 'serve' ? 'dev' : buildId),
  },
  plugins: [localAssetPackPlugin()],
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    fs: {
      allow: ['..'],
    },
    proxy: onlineProxy,
  },
  preview: {
    proxy: onlineProxy,
  },
}));

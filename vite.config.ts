import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * 开发环境下，Markdown 中的相对资源（./assets/a.png）由 Vite 页面基址发出请求。
 * 该中间件会在当前打开的文档目录中查找对应文件，并支持 Range 请求（视频拖动）。
 */
function docMediaPlugin(): Plugin {
  let docDir = '';
  return {
    name: 'mojian-doc-media',
    configureServer(server) {
      server.middlewares.use('/__docdir', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          try {
            docDir = JSON.parse(body || '{}').dir || '';
          } catch {
            docDir = '';
          }
          res.statusCode = 200;
          res.end('ok');
        });
      });

      server.middlewares.use((req, res, next) => {
        if (!docDir || !req.url || (req.method !== 'GET' && req.method !== 'HEAD')) {
          next();
          return;
        }
        let pathname: string;
        try {
          pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        } catch {
          next();
          return;
        }
        if (
          pathname.startsWith('/@') ||
          pathname.startsWith('/src/') ||
          pathname.startsWith('/node_modules/') ||
          pathname.startsWith('/vditor/') ||
          pathname.startsWith('/__') ||
          pathname === '/' ||
          pathname === '/index.html'
        ) {
          next();
          return;
        }
        const base = path.resolve(docDir);
        const target = path.resolve(base, `.${pathname}`);
        if (target !== base && !target.startsWith(base + path.sep)) {
          next();
          return;
        }
        let stat: fs.Stats;
        try {
          stat = fs.statSync(target);
        } catch {
          next();
          return;
        }
        if (!stat.isFile()) {
          next();
          return;
        }
        const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
        const range = req.headers.range;
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', type);
        res.setHeader('Cache-Control', 'no-cache');
        if (range) {
          const match = /bytes=(\d*)-(\d*)/.exec(range);
          if (match) {
            const start = match[1] ? parseInt(match[1], 10) : 0;
            const end = match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
            if (start <= end && end < stat.size) {
              res.statusCode = 206;
              res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
              res.setHeader('Content-Length', end - start + 1);
              if (req.method === 'HEAD') {
                res.end();
              } else {
                fs.createReadStream(target, { start, end }).pipe(res);
              }
              return;
            }
          }
        }
        res.statusCode = 200;
        res.setHeader('Content-Length', stat.size);
        if (req.method === 'HEAD') {
          res.end();
        } else {
          fs.createReadStream(target).pipe(res);
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), docMediaPlugin()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    assetsDir: '_app',
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
  },
});

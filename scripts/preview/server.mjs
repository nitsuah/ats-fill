/**
 * Preview harness — zero-dependency static server for the popup UI.
 *
 *   npm run preview            → http://localhost:4173/popup/popup.html?standalone=1
 *
 * Serves the repo root and injects the chrome shim + router into popup.html so
 * the real popup (HTML, CSS, JS, background handlers) runs as a normal web page
 * against fictional demo data. Use it for UI work; e2e tests still load the
 * real extension.
 *
 * Binds to 127.0.0.1 by default. To preview from inside Docker (so the host
 * can reach the published port), run with HOST=0.0.0.0 and publish the port
 * to loopback only, e.g. `docker run -e HOST=0.0.0.0 -p 127.0.0.1:4173:4173 ...`.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REAL_ROOT = realpathSync(ROOT);
const PORT = Number(process.env.PORT || 4173);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};
const INJECT = [
  '<script type="module" src="/scripts/preview/shim.mjs"></script>',
  '<script type="module" src="/scripts/preview/router.mjs"></script>',
].join('\n  ');

export function createPreviewServer() {
  return http.createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (pathname === '/') {
        res.writeHead(302, { location: '/popup/popup.html?standalone=1' });
        return res.end();
      }
      let decoded;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        res.writeHead(400);
        return res.end('Bad request');
      }
      if (decoded.includes('\0')) {
        res.writeHead(400);
        return res.end('Bad request');
      }
      const file = path.resolve(ROOT, '.' + path.sep + decoded);
      const rel = path.relative(ROOT, file);
      if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
        res.writeHead(403);
        return res.end();
      }
      try {
        // Resolve symlinks so a link inside the repo cannot lead outside it.
        const realRel = path.relative(REAL_ROOT, await fs.realpath(file));
        if (!realRel || realRel === '..' || realRel.startsWith('..' + path.sep) || path.isAbsolute(realRel)) {
          res.writeHead(403);
          return res.end();
        }
        let body = await fs.readFile(file);
        if (pathname === '/popup/popup.html') {
        const injectHtml = INJECT;
        body = body.toString().replace('<script type="module" src="popup.js"></script>', injectHtml + '\n  <script type="module" src="popup.js"></script>');
        }
        res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const HOST = process.env.HOST || '127.0.0.1';
  createPreviewServer().listen(PORT, HOST, () => {
    console.log(`ats-fill preview → http://localhost:${PORT}/popup/popup.html?standalone=1`);
  });
}

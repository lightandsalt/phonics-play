import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  // the first sounds (15–300 ms) are .wav: an MP3 of a clip that short is mostly codec delay
  '.wav': 'audio/wav',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

const ALLOWED_EXTENSIONS = new Set(Object.keys(MIME_TYPES));

function resolveSafePublicPath(requestUrl) {
  let decodedPath;
  try {
    const parsed = new URL(requestUrl || '/', 'http://localhost');
    decodedPath = decodeURIComponent(parsed.pathname);
  } catch {
    return { status: 400 };
  }

  if (decodedPath.includes('\0') || decodedPath.includes('\\')) {
    return { status: 403 };
  }

  if (decodedPath === '/') {
    decodedPath = '/index.html';
  }

  const segments = decodedPath.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || seg.startsWith('.')) {
      return { status: 403 };
    }
  }

  const resolved = path.resolve(PUBLIC_DIR, ...segments);
  const rel = path.relative(PUBLIC_DIR, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return { status: 403 };
  }

  const ext = path.extname(resolved).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return { status: 403 };
  }

  return { status: 200, filePath: resolved, ext };
}

export function createServer() {
  return http.createServer(async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    const check = resolveSafePublicPath(req.url);
    if (check.status !== 200) {
      res.writeHead(check.status, {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(check.status === 403 ? 'Forbidden' : 'Bad Request');
      return;
    }

    try {
      const realPublic = await fs.realpath(PUBLIC_DIR);
      const realFile = await fs.realpath(check.filePath);
      const realRel = path.relative(realPublic, realFile);
      if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
        res.writeHead(403, {
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Content-Type-Options': 'nosniff'
        });
        res.end('Forbidden');
        return;
      }

      const realExt = path.extname(realFile).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(realExt)) {
        res.writeHead(403, {
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Content-Type-Options': 'nosniff'
        });
        res.end('Forbidden');
        return;
      }

      const stat = await fs.stat(realFile);
      if (!stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const data = req.method === 'HEAD' ? null : await fs.readFile(realFile);
      const contentType = MIME_TYPES[realExt];
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': ['.html', '.css', '.js', '.json'].includes(realExt) ? 'no-store' : 'public, max-age=300'
      });

      res.end(data ?? undefined);
    } catch (err) {
      const code = err?.code === 'ENOENT' ? 404 : 500;
      if (!res.headersSent) {
        res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(code === 404 ? 'Not Found' : 'Internal Server Error');
      } else {
        res.destroy();
      }
    }
  });
}

function getLanAddresses() {
  const results = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        results.push(net.address);
      }
    }
  }
  return results;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const args = new Set(process.argv.slice(2));
  const lan = args.has('--lan');
  const host = lan ? '0.0.0.0' : '127.0.0.1';
  const port = Number(process.env.PORT) || 4173;

  const server = createServer();
  server.listen(port, host, () => {
    console.log('');
    console.log('Phonics Play server is running (public/ allowlist mode)');
    console.log(`- Local:   http://127.0.0.1:${port}`);
    if (lan) {
      const ips = getLanAddresses();
      for (const ip of ips) {
        console.log(`- Wi-Fi:   http://${ip}:${port}`);
      }
      console.log('');
      console.log('[안내] LAN 접속 시 Windows 방화벽은 반드시 "개인 네트워크(Private)"만 허용하세요.');
      console.log('[안내] localhost와 LAN IP는 브라우저 origin이 다르므로 설정/별 개수가 기기별로 별도 저장됩니다.');
    } else {
      console.log('- Tip:     아이패드/폰으로 같은 와이파이에서 열려면 `node scripts/serve.mjs --lan` 으로 실행하세요.');
    }
    console.log('');
  });
}

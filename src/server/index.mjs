import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveConfig } from './config.mjs';
import { createStorageProvider } from './storage/provider.mjs';

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function streamFile(req, res, filePath, contentType, stat, cacheControl) {
  const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag, 'Cache-Control': cacheControl });
    res.end();
    return;
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
  });

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      sendError(res, 500, 'Failed to read file');
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
}

function safeDecodeURIComponent(value) {
  try {
    return { ok: true, value: decodeURIComponent(value) };
  } catch {
    return { ok: false, value: '' };
  }
}

export function createAppServer(config = resolveConfig()) {
  const storage = createStorageProvider(config);
  const publicRoot = path.resolve(config.publicDir);

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method || 'GET';
      if (method !== 'GET' && method !== 'HEAD') {
        sendError(res, 405, 'Method not allowed');
        return;
      }

      const rawUrl = req.url || '/';
      const parsed = new URL(rawUrl, `http://${req.headers.host || '127.0.0.1'}`);
      const rawPathname = rawUrl.split('?')[0];

      // 1. Health check endpoint
      if (parsed.pathname === '/api/health') {
        const health = await storage.getHealth();
        sendJson(res, 200, health);
        return;
      }

      // 2. Collection manifest endpoint
      if (parsed.pathname === '/api/collection') {
        const collection = await storage.getCollection();
        sendJson(res, 200, collection);
        return;
      }

      // 3. External DATA_ROOT media streaming with strict traversal protection
      if (rawPathname.startsWith('/api/media/')) {
        const rawSuffix = rawPathname.slice('/api/media/'.length);
        const decoded = safeDecodeURIComponent(rawSuffix);
        if (!decoded.ok) {
          sendError(res, 400, 'Malformed media path encoding');
          return;
        }
        const resolved = await storage.resolveMediaFile(decoded.value);
        if (!resolved.ok) {
          sendError(res, resolved.status, resolved.error);
          return;
        }
        streamFile(
          req,
          res,
          resolved.filePath,
          resolved.contentType,
          resolved.stat,
          'public, max-age=300, must-revalidate'
        );
        return;
      }

      // 3b. External DATA_ROOT cached thumbnails with strict traversal protection
      if (rawPathname.startsWith('/api/thumb/')) {
        const rawSuffix = rawPathname.slice('/api/thumb/'.length);
        const decoded = safeDecodeURIComponent(rawSuffix);
        if (!decoded.ok) {
          sendError(res, 400, 'Malformed thumb path encoding');
          return;
        }
        const resolved = await storage.resolveThumbFile(decoded.value);
        if (!resolved.ok) {
          sendError(res, resolved.status, resolved.error);
          return;
        }
        streamFile(
          req,
          res,
          resolved.filePath,
          resolved.contentType,
          resolved.stat,
          'public, max-age=3600, must-revalidate'
        );
        return;
      }

      if (parsed.pathname.startsWith('/api/')) {
        sendError(res, 404, 'API endpoint not found');
        return;
      }

      // 4. Static frontend assets from public/
      const decodedPath = safeDecodeURIComponent(rawPathname);
      if (!decodedPath.ok || decodedPath.value.includes('\0')) {
        sendError(res, 400, 'Invalid URL path');
        return;
      }

      let relPath = decodedPath.value === '/' ? 'index.html' : decodedPath.value.replace(/^\/+/, '');
      if (relPath.split('/').some((seg) => seg === '..')) {
        sendError(res, 403, 'Path traversal forbidden');
        return;
      }

      const candidate = path.resolve(publicRoot, relPath);
      const relCheck = path.relative(publicRoot, candidate);
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
        sendError(res, 403, 'Forbidden');
        return;
      }

      let filePath = candidate;
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      } else if (!fs.existsSync(filePath) && !path.extname(relPath)) {
        filePath = path.join(publicRoot, 'index.html');
      }

      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        sendError(res, 404, 'Not found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = STATIC_MIME[ext] || 'application/octet-stream';
      const stat = fs.statSync(filePath);
      const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=60';
      streamFile(req, res, filePath, contentType, stat, cacheControl);
    } catch (err) {
      console.error('Server request error:', err);
      if (!res.headersSent) {
        sendError(res, 500, 'Internal server error');
      }
    }
  });

  return { server, storage, config };
}

// Execute when launched directly
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = resolveConfig();
  const { server } = createAppServer(config);
  server.listen(config.port, config.host, () => {
    const displayHost = config.host === '0.0.0.0' ? 'localhost' : config.host;
    console.log(`母亲的珍藏 (Mom's Collectible Showcase)已启动: http://${displayHost}:${config.port}`);
    console.log(`DATA_ROOT [${config.dataRootSource}]: ${config.dataRoot}`);
  });
}

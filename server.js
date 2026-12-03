import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import app from './worker.js';
import { ensureSchema, memoryDatabase, postgresDatabase, supabasePool } from './database.js';
import { memoryStorage } from './storage.js';

const port = Number(process.env.PORT) || 3000;
const host = '0.0.0.0';
const publicDir = resolve(fileURLToPath(new URL('./public', import.meta.url)));
const nodeModulesDir = resolve(fileURLToPath(new URL('./node_modules', import.meta.url)));

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pfb': 'application/octet-stream',
  '.bcmap': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const vendorFiles = {
  '/vendor/pdf.min.mjs': resolve(nodeModulesDir, 'pdfjs-dist/build/pdf.min.mjs'),
  '/vendor/pdf.worker.min.mjs': resolve(nodeModulesDir, 'pdfjs-dist/build/pdf.worker.min.mjs'),
  '/vendor/purify.es.mjs': resolve(nodeModulesDir, 'dompurify/dist/purify.es.mjs'),
  '/vendor/mammoth.browser.min.js': resolve(nodeModulesDir, 'mammoth/mammoth.browser.min.js'),
  '/vendor/jszip.min.js': resolve(nodeModulesDir, 'jszip/dist/jszip.min.js'),
};

const vendorDirs = {
  '/vendor/cmaps/': resolve(nodeModulesDir, 'pdfjs-dist/cmaps'),
  '/vendor/standard_fonts/': resolve(nodeModulesDir, 'pdfjs-dist/standard_fonts'),
};

const services = {
  DB: memoryDatabase(),
  FILES: memoryStorage(),
};

let dbReady = Promise.resolve();

if (process.env.SUPABASE_DATABASE_URL) {
  const pool = supabasePool(process.env.SUPABASE_DATABASE_URL);
  dbReady = ensureSchema(pool)
    .then(() => {
      services.DB = postgresDatabase(pool);
      console.log('[DB] Connected to PostgreSQL via SUPABASE_DATABASE_URL.');
    })
    .catch(error => {
      console.warn(
        `[DB] SUPABASE_DATABASE_URL unavailable (${error.code || error.name}: ${error.message}) — falling back to in-memory database (demo admin: pentadbir / pentadbir1234)`,
      );
      pool.end().catch(() => {});
    });
} else {
  console.warn('[AI Studio] SUPABASE_DATABASE_URL not set — using in-memory database (demo admin: pentadbir / pentadbir1234)');
}

async function sendFile(filePath, method, res, cacheControl) {
  const ext = extname(filePath).toLowerCase();
  const contentType = mimeTypes[ext] || 'application/octet-stream';
  const headers = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    ...(cacheControl ? { 'Cache-Control': cacheControl } : {}),
  };

  if (method === 'HEAD') {
    res.writeHead(200, headers).end();
    return;
  }

  const body = await readFile(filePath);
  res.writeHead(200, { ...headers, 'Content-Length': String(body.byteLength) }).end(body);
}

async function serveVendor(pathname, method, res) {
  if (Object.hasOwn(vendorFiles, pathname)) {
    await sendFile(vendorFiles[pathname], method, res, 'public, max-age=86400');
    return true;
  }
  for (const [prefix, dir] of Object.entries(vendorDirs)) {
    if (!pathname.startsWith(prefix)) continue;
    let rel;
    try {
      rel = decodeURIComponent(pathname.slice(prefix.length));
    } catch {
      res.writeHead(400).end('Bad Request');
      return true;
    }
    const target = resolve(dir, rel);
    if (target !== dir && !target.startsWith(dir + sep)) {
      res.writeHead(403).end('Forbidden');
      return true;
    }
    try {
      const info = await stat(target);
      if (!info.isFile()) {
        res.writeHead(404).end('Not Found');
        return true;
      }
      await sendFile(target, method, res, 'public, max-age=86400');
      return true;
    } catch {
      res.writeHead(404).end('Not Found');
      return true;
    }
  }
  return false;
}

async function serveStatic(pathname, method, res) {
  if (pathname.startsWith('/vendor/') && await serveVendor(pathname, method, res)) {
    return;
  }

  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400).end('Bad Request');
    return;
  }

  const relativePath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const fullPath = resolve(publicDir, relativePath);
  if (fullPath !== publicDir && !fullPath.startsWith(publicDir + sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  let filePath = fullPath;
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = resolve(filePath, 'index.html');
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not Found');
    return;
  }

  await sendFile(filePath, method, res);
}

const maxBodyBytes = 6 * 1024 * 1024;
const maxChunkBytes = 1024 * 1024;
const uploadSessions = new Map();

function pruneUploadSessions() {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [key, session] of uploadSessions.entries()) {
    if (session.created < cutoff) uploadSessions.delete(key);
  }
}

async function readBody(req, limit = maxBodyBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) {
      throw Object.assign(new Error('Fail melebihi had saiz.'), { status: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function sendJson(res, status, data) {
  const payload = Buffer.from(JSON.stringify(data));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': String(payload.byteLength),
  }).end(payload);
}

async function authenticateUploader(req, url) {
  const origin = req.headers.origin;
  if ((origin && origin !== url.origin) || req.headers['sec-fetch-site'] === 'cross-site') {
    throw Object.assign(new Error('Asal permintaan tidak dibenarkan.'), { status: 403 });
  }
  const cookie = req.headers.cookie || '';
  const stateReq = new Request(new URL('/api/state', url), {
    method: 'GET',
    headers: cookie ? { Cookie: cookie } : {},
  });
  const stateRes = await app.fetch(stateReq, services);
  if (!stateRes.ok) {
    const err = await stateRes.json().catch(() => ({}));
    throw Object.assign(new Error(err.error || 'Sila log masuk untuk meneruskan.'), { status: stateRes.status });
  }
  const data = await stateRes.json();
  if (!['Pentadbir', 'GKMP'].includes(data.user?.role)) {
    throw Object.assign(new Error('Akaun ini mempunyai akses baca sahaja.'), { status: 403 });
  }
  return data.user;
}

async function handleChunkedUpload(req, res, url, proto) {
  await dbReady;
  pruneUploadSessions();
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Kaedah tidak dibenarkan.' });
    return;
  }

  let user;
  try {
    user = await authenticateUploader(req, url);
  } catch (error) {
    await readBody(req, maxChunkBytes).catch(() => {});
    sendJson(res, error.status || 401, { error: error.message });
    return;
  }

  if (url.pathname === '/api/upload-chunks/init') {
    await readBody(req, 16_384).catch(() => {});
    if (uploadSessions.size >= 32) {
      sendJson(res, 429, { error: 'Terlalu banyak muat naik serentak. Cuba sebentar lagi.' });
      return;
    }
    const uploadId = crypto.randomUUID();
    uploadSessions.set(uploadId, { userId: user.id, chunks: [], bytes: 0, created: Date.now() });
    sendJson(res, 201, { uploadId });
    return;
  }

  const chunkMatch = url.pathname.match(/^\/api\/upload-chunks\/([a-f0-9-]+)(\/complete)?$/);
  if (!chunkMatch) {
    await readBody(req, 16_384).catch(() => {});
    sendJson(res, 404, { error: 'Halaman tidak ditemui.' });
    return;
  }

  const [, uploadId, isComplete] = chunkMatch;
  const session = uploadSessions.get(uploadId);
  if (!session || session.userId !== user.id) {
    await readBody(req, maxChunkBytes).catch(() => {});
    sendJson(res, 404, { error: 'Sesi muat naik tidak ditemui atau sudah tamat tempoh.' });
    return;
  }

  if (!isComplete) {
    let chunk;
    try {
      chunk = await readBody(req, maxChunkBytes);
    } catch (error) {
      sendJson(res, error.status || 400, { error: error.message });
      return;
    }
    if (session.bytes + chunk.length > maxBodyBytes) {
      uploadSessions.delete(uploadId);
      sendJson(res, 413, { error: 'Fail melebihi had saiz.' });
      return;
    }
    session.chunks.push(chunk);
    session.bytes += chunk.length;
    sendJson(res, 200, { ok: true, received: session.bytes });
    return;
  }

  let meta;
  try {
    const raw = await readBody(req, 32_768);
    meta = JSON.parse(raw.toString('utf8'));
  } catch {
    uploadSessions.delete(uploadId);
    sendJson(res, 400, { error: 'Data borang tidak sah.' });
    return;
  }

  uploadSessions.delete(uploadId);
  const fileBuffer = Buffer.concat(session.chunks);
  const fd = new FormData();
  for (const key of ['title', 'subject', 'year', 'category', 'form', 'topic', 'description', 'confirm']) {
    if (meta[key] !== undefined && meta[key] !== null) fd.set(key, String(meta[key]));
  }
  fd.set('file', new File([fileBuffer], String(meta.filename || 'dokumen')));

  const headers = new Headers();
  if (req.headers.cookie) headers.set('Cookie', String(req.headers.cookie));
  if (req.headers.origin) headers.set('Origin', String(req.headers.origin));
  if (req.headers['sec-fetch-site']) headers.set('Sec-Fetch-Site', String(req.headers['sec-fetch-site']));

  const webRequest = new Request(new URL('/api/files', url), { method: 'POST', headers, body: fd });
  const webResponse = await app.fetch(webRequest, services);
  await writeWebResponse(req, res, url, proto, webResponse);
}

async function writeWebResponse(req, res, url, proto, webResponse) {
  const responseHeaders = {};
  for (const [key, value] of webResponse.headers.entries()) {
    const lower = key.toLowerCase();
    if (lower === 'set-cookie' || lower === 'transfer-encoding') continue;
    if (lower === 'content-security-policy' && value.includes('frame-ancestors')) continue;
    responseHeaders[key] = value;
  }

  let setCookies = typeof webResponse.headers.getSetCookie === 'function'
    ? webResponse.headers.getSetCookie()
    : [];
  if (proto === 'https' && setCookies.length) {
    setCookies = setCookies.map(cookie => {
      let updated = cookie.replace(/SameSite=Strict/i, 'SameSite=None; Partitioned');
      if (!/;\s*Secure\b/i.test(updated)) updated += '; Secure';
      return updated;
    });
  }
  if (setCookies.length) {
    responseHeaders['set-cookie'] = setCookies;
  }

  if (!webResponse.body || req.method === 'HEAD') {
    res.writeHead(webResponse.status, responseHeaders).end();
    return;
  }

  const isBinaryDownload = url.pathname.endsWith('/download') || url.pathname.endsWith('/preview');
  if (isBinaryDownload) {
    res.writeHead(webResponse.status, responseHeaders);
    const stream = Readable.fromWeb(webResponse.body);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
    return;
  }

  const payload = Buffer.from(await webResponse.arrayBuffer());
  responseHeaders['content-length'] = String(payload.byteLength);
  res.writeHead(webResponse.status, responseHeaders).end(payload);
}

async function handleApi(req, res, url, proto) {
  await dbReady;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (lower === 'connection' || lower === 'keep-alive' || lower === 'transfer-encoding') continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }

  const init = { method: req.method, headers };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    try {
      init.body = await readBody(req);
    } catch (error) {
      if (error.status === 413) {
        sendJson(res, 413, { error: error.message });
        return;
      }
      throw error;
    }
  }

  const webRequest = new Request(url, init);
  const webResponse = await app.fetch(webRequest, services);
  await writeWebResponse(req, res, url, proto, webResponse);
}

const server = createServer(async (req, res) => {
  try {
    const originHint = String(req.headers.origin || req.headers.referer || '');
    const proto = String(
      req.headers['x-forwarded-proto'] || (originHint.startsWith('https://') ? 'https' : 'http'),
    ).split(',')[0].trim();

    let reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || `127.0.0.1:${port}`).split(',')[0].trim();
    if (
      /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqHost) &&
      req.headers['sec-fetch-site'] === 'same-origin' &&
      req.headers.origin
    ) {
      try {
        reqHost = new URL(String(req.headers.origin)).host;
      } catch {}
    }

    const url = new URL(req.url || '/', `${proto}://${reqHost}`);

    if (url.pathname.startsWith('/api/upload-chunks/')) {
      await handleChunkedUpload(req, res, url, proto);
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url, proto);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end('Method Not Allowed');
      return;
    }

    await serveStatic(url.pathname, req.method, res);
  } catch (error) {
    console.error('Server error:', error);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ error: 'Ralat pelayan.' }));
  }
});

server.listen(port, host, () => {
  console.log(`Pusat Sumber Digital listening on http://${host}:${port}`);
});

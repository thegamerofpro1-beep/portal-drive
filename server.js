import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import app from './worker.js';
import { ensureSchema, memoryDatabase, parseSupabaseConfig, postgresDatabase, supabasePool } from './database.js';
import { bearerDriveStorage, ensureDriveFolder, googleDriveStorage, memoryStorage } from './storage.js';

const port = Number(process.env.PORT) || 3000;
const host = '0.0.0.0';
const rootDir = resolve(fileURLToPath(new URL('.', import.meta.url)));
const publicDir = resolve(rootDir, 'public');
const nodeModulesDir = resolve(rootDir, 'node_modules');
const firebaseConfigPath = resolve(rootDir, 'firebase-applet-config.json');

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
  '/vendor/firebase-app.js': resolve(nodeModulesDir, 'firebase/firebase-app.js'),
  '/vendor/qrcode.mjs': resolve(nodeModulesDir, 'qrcode-generator/dist/qrcode.mjs'),
};

const vendorDirs = {
  '/vendor/cmaps/': resolve(nodeModulesDir, 'pdfjs-dist/cmaps'),
  '/vendor/standard_fonts/': resolve(nodeModulesDir, 'pdfjs-dist/standard_fonts'),
};

let cachedFirebaseAuthBundle = null;
let cachedFirebaseConfig = null;

const hasServerDriveEnv = Boolean(
  process.env.GOOGLE_DRIVE_CLIENT_ID &&
  process.env.GOOGLE_DRIVE_CLIENT_SECRET &&
  process.env.GOOGLE_DRIVE_REFRESH_TOKEN &&
  process.env.GOOGLE_DRIVE_FOLDER_ID,
);

const legacyMemoryStorage = memoryStorage();
const serverDriveStorage = hasServerDriveEnv ? googleDriveStorage(process.env) : null;
const driveFolderCache = new Map();

let activePool = null;
let dbMode = 'memory';
let dbReconnectPromise = null;
let lastDbAttemptAt = 0;

const services = {
  DB: memoryDatabase(),
  FILES: serverDriveStorage || legacyMemoryStorage,
};

async function connectPostgresOnce(conn, parsed) {
  const attempts = parsed.hasBracketedPassword ? [false, true] : [false];
  let lastError;
  for (const stripPasswordBrackets of attempts) {
    const pool = supabasePool(conn, { stripPasswordBrackets });
    try {
      await ensureSchema(pool);
      activePool = pool;
      dbMode = 'postgres';
      services.DB = postgresDatabase(pool);
      console.log('[DB] Connected to PostgreSQL via SUPABASE_DATABASE_URL.');
      return { connected: true };
    } catch (error) {
      lastError = error;
      await pool.end().catch(() => {});
      if (error.code !== '28P01') break;
    }
  }
  return { connected: false, error: lastError };
}

async function initDatabase({ maxRetries = 2 } = {}) {
  lastDbAttemptAt = Date.now();
  const conn = process.env.SUPABASE_DATABASE_URL?.trim();
  if (!conn) {
    console.log('[DB] SUPABASE_DATABASE_URL not set — using in-memory database (demo admin: pentadbir / pentadbir1234)');
    return false;
  }

  let parsed;
  try {
    parsed = parseSupabaseConfig(conn);
  } catch (error) {
    console.log(`[DB] Invalid SUPABASE_DATABASE_URL (${error.message}) — using in-memory database (demo admin: pentadbir / pentadbir1234)`);
    return false;
  }

  let lastError;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const result = await connectPostgresOnce(conn, parsed);
    if (result.connected) return true;
    lastError = result.error;
    if (lastError?.code === '28P01' || attempt >= maxRetries) break;
    await new Promise(resolve => setTimeout(resolve, 1500));
  }

  console.log(
    `[DB] Using in-memory database (demo admin: pentadbir / pentadbir1234) because SUPABASE_DATABASE_URL failed (${lastError?.code || lastError?.name || 'error'}).`,
  );
  return false;
}

function reconnectIfNeeded() {
  if (dbMode === 'postgres') return Promise.resolve(true);
  if (!process.env.SUPABASE_DATABASE_URL?.trim()) return Promise.resolve(false);
  if (dbReconnectPromise) return dbReconnectPromise;
  if (Date.now() - lastDbAttemptAt < 15_000) return Promise.resolve(false);
  dbReconnectPromise = initDatabase({ maxRetries: 1 }).finally(() => {
    dbReconnectPromise = null;
  });
  return dbReconnectPromise;
}

const dbReady = initDatabase();

function tokenKey(token) {
  return createHash('sha256').update(token).digest('hex');
}

function extractBearerToken(req) {
  const raw = String(req.headers.authorization || '').trim();
  const match = raw.match(/^Bearer\s+([^\s]+)$/i);
  return match ? match[1] : null;
}

async function getOrEnsureDriveFolder(accessToken) {
  const key = tokenKey(accessToken);
  const now = Date.now();
  const cached = driveFolderCache.get(key);
  if (cached && cached.expires > now) {
    return cached.folder;
  }
  const folder = await ensureDriveFolder(accessToken);
  if (driveFolderCache.size > 100) {
    for (const [k, v] of driveFolderCache.entries()) {
      if (v.expires <= now) driveFolderCache.delete(k);
    }
  }
  driveFolderCache.set(key, { folder, expires: now + 30 * 60 * 1000 });
  return folder;
}

function createRequestEnv(req) {
  const accessToken = extractBearerToken(req);
  let driveAuthError = null;

  async function resolveDriveStorage() {
    if (serverDriveStorage) return serverDriveStorage;
    if (!accessToken) {
      const msg = 'Sila sambungkan akaun Google Drive terlebih dahulu untuk menggunakan storan fail.';
      driveAuthError = msg;
      throw Object.assign(new Error(msg), { status: 401, code: 'drive_auth_required', driveAuthRequired: true });
    }
    try {
      const folder = await getOrEnsureDriveFolder(accessToken);
      return bearerDriveStorage(accessToken, folder.id);
    } catch (error) {
      if (error.driveAuthRequired || error.code === 'drive_auth_required') {
        driveFolderCache.delete(tokenKey(accessToken));
        driveAuthError = error.message;
      }
      throw error;
    }
  }

  async function runDrive(action) {
    const drive = await resolveDriveStorage();
    try {
      return await action(drive);
    } catch (error) {
      if (error.driveAuthRequired || error.code === 'drive_auth_required') {
        if (accessToken) driveFolderCache.delete(tokenKey(accessToken));
        driveAuthError = error.message;
      }
      throw error;
    }
  }

  const FILES = {
    async createId() {
      return runDrive(drive => drive.createId());
    },
    async put(id, body, name) {
      return runDrive(drive => drive.put(id, body, name));
    },
    async get(id) {
      if (String(id).startsWith('mem_')) return legacyMemoryStorage.get(id);
      return runDrive(drive => drive.get(id));
    },
    async delete(id) {
      if (String(id).startsWith('mem_')) return legacyMemoryStorage.delete(id);
      return runDrive(drive => drive.delete(id));
    },
  };

  return {
    env: { DB: services.DB, FILES },
    getDriveAuthError: () => driveAuthError,
  };
}

const htmlCsp = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com https://accounts.google.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com",
  "font-src 'self' data:",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://accounts.google.com",
  "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

async function sendFile(filePath, method, res, cacheControl, proto = 'http') {
  const ext = extname(filePath).toLowerCase();
  const contentType = mimeTypes[ext] || 'application/octet-stream';
  const headers = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...(ext === '.html' ? { 'Content-Security-Policy': htmlCsp } : {}),
    ...(proto === 'https' ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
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
  if (pathname === '/vendor/firebase-auth.js') {
    if (!cachedFirebaseAuthBundle) {
      const raw = await readFile(resolve(nodeModulesDir, 'firebase/firebase-auth.js'), 'utf8');
      const rewritten = raw.replace(
        /https:\/\/www\.gstatic\.com\/firebasejs\/[^/"']+\/firebase-app\.js/g,
        '/vendor/firebase-app.js',
      );
      cachedFirebaseAuthBundle = Buffer.from(rewritten, 'utf8');
    }
    const headers = {
      'Content-Type': 'text/javascript; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Cache-Control': 'public, max-age=86400',
      'Content-Length': String(cachedFirebaseAuthBundle.byteLength),
    };
    res.writeHead(200, headers).end(method === 'HEAD' ? undefined : cachedFirebaseAuthBundle);
    return true;
  }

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

async function serveStatic(pathname, method, res, proto = 'http') {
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

  await sendFile(filePath, method, res, undefined, proto);
}

const maxBodyBytes = 27 * 1024 * 1024;
const maxChunkBytes = 1024 * 1024;
const uploadSessions = new Map();

function pruneUploadSessions() {
  const cutoff = Date.now() - 5 * 60 * 1000;
  for (const [key, session] of uploadSessions.entries()) {
    if (session.created < cutoff) uploadSessions.delete(key);
  }
}

function getClientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.socket?.remoteAddress || 'local';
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
    'Referrer-Policy': 'same-origin',
    'Content-Length': String(payload.byteLength),
  }).end(payload);
}

async function authenticatePortalUser(req, url, requirePublisher = false) {
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  let refererOrigin = null;
  if (!origin && referer) {
    try { refererOrigin = new URL(String(referer)).origin; } catch { refererOrigin = 'invalid'; }
  }
  if (
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    ((origin && origin !== url.origin) ||
      (refererOrigin && refererOrigin !== url.origin) ||
      req.headers['sec-fetch-site'] === 'cross-site')
  ) {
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
  if (requirePublisher && !['Pentadbir', 'GKMP', 'Guru'].includes(data.user?.role)) {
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
    user = await authenticatePortalUser(req, url, true);
  } catch (error) {
    await readBody(req, maxChunkBytes).catch(() => {});
    sendJson(res, error.status || 401, { error: error.message });
    return;
  }

  if (url.pathname === '/api/upload-chunks/init') {
    await readBody(req, 16_384).catch(() => {});
    if (!hasServerDriveEnv && !extractBearerToken(req)) {
      sendJson(res, 401, {
        error: 'Sila sambungkan akaun Google Drive terlebih dahulu sebelum memuat naik bahan.',
        driveAuthRequired: true,
      });
      return;
    }
    let userSessions = 0;
    for (const s of uploadSessions.values()) if (s.userId === user.id) userSessions++;
    if (uploadSessions.size >= 32 || userSessions >= 6) {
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
  const safeUploadName = String(meta.filename || 'dokumen').replace(/[\x00-\x1f\x7f]/g, '').split(/[\\/]/).pop() || 'dokumen';
  fd.set('file', new File([fileBuffer], safeUploadName));

  const headers = new Headers();
  if (req.headers.cookie) headers.set('Cookie', String(req.headers.cookie));
  if (req.headers.origin) headers.set('Origin', String(req.headers.origin));
  if (req.headers.referer) headers.set('Referer', String(req.headers.referer));
  if (req.headers['sec-fetch-site']) headers.set('Sec-Fetch-Site', String(req.headers['sec-fetch-site']));
  if (req.headers.authorization) headers.set('Authorization', String(req.headers.authorization));
  headers.set('x-portal-client-ip', getClientIp(req));

  const { env: reqEnv, getDriveAuthError } = createRequestEnv(req);
  const webRequest = new Request(new URL('/api/files', url), { method: 'POST', headers, body: fd });
  const webResponse = await app.fetch(webRequest, reqEnv);
  const driveErr = getDriveAuthError();
  if (driveErr) {
    sendJson(res, 401, { error: driveErr, driveAuthRequired: true });
    return;
  }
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

  const isBinaryDownload = webResponse.ok && (url.pathname.endsWith('/download') || url.pathname.endsWith('/preview'));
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
  if (dbMode === 'memory' && process.env.SUPABASE_DATABASE_URL?.trim()) {
    await reconnectIfNeeded();
  }

  if (req.method === 'GET' && url.pathname === '/api/health') {
    try {
      if (activePool) {
        await activePool.query('SELECT 1');
      }
      sendJson(res, 200, { ok: true, db: dbMode, drive: hasServerDriveEnv ? 'server' : 'oauth' });
    } catch {
      sendJson(res, 503, { ok: false, db: dbMode });
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/firebase-config') {
    try {
      if (!cachedFirebaseConfig) {
        const raw = await readFile(firebaseConfigPath, 'utf8');
        const parsed = JSON.parse(raw);
        cachedFirebaseConfig = {
          projectId: parsed.projectId,
          appId: parsed.appId,
          apiKey: parsed.apiKey,
          authDomain: parsed.authDomain,
          storageBucket: parsed.storageBucket,
          messagingSenderId: parsed.messagingSenderId,
        };
      }
      sendJson(res, 200, cachedFirebaseConfig);
    } catch {
      sendJson(res, 404, { error: 'Konfigurasi Firebase tidak ditemui.' });
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/drive/status') {
    sendJson(res, 200, {
      mode: hasServerDriveEnv ? 'server' : 'oauth',
      serverConfigured: hasServerDriveEnv,
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/drive/verify') {
    await readBody(req, 16_384).catch(() => {});
    try {
      await authenticatePortalUser(req, url, false);
    } catch (error) {
      sendJson(res, error.status || 401, { error: error.message });
      return;
    }

    if (hasServerDriveEnv) {
      sendJson(res, 200, { ok: true, mode: 'server', folderName: 'Google Drive Sekolah' });
      return;
    }

    const accessToken = extractBearerToken(req);
    if (!accessToken) {
      sendJson(res, 401, {
        error: 'Sila sambungkan akaun Google Drive terlebih dahulu.',
        driveAuthRequired: true,
      });
      return;
    }

    try {
      const folder = await getOrEnsureDriveFolder(accessToken);
      sendJson(res, 200, { ok: true, mode: 'oauth', folderId: folder.id, folderName: folder.name });
    } catch (error) {
      if (error.driveAuthRequired || error.code === 'drive_auth_required') {
        driveFolderCache.delete(tokenKey(accessToken));
        sendJson(res, 401, { error: error.message, driveAuthRequired: true });
        return;
      }
      sendJson(res, error.status || 502, { error: error.message || 'Gagal menyambung ke Google Drive.' });
    }
    return;
  }

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (
      lower === 'connection' ||
      lower === 'keep-alive' ||
      lower === 'transfer-encoding' ||
      lower === 'x-vercel-forwarded-for' ||
      lower === 'x-portal-client-ip'
    ) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }
  headers.set('x-portal-client-ip', getClientIp(req));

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

  const { env: reqEnv, getDriveAuthError } = createRequestEnv(req);
  const webRequest = new Request(url, init);
  const webResponse = await app.fetch(webRequest, reqEnv);
  const driveErr = getDriveAuthError();
  if (driveErr) {
    sendJson(res, 401, { error: driveErr, driveAuthRequired: true });
    return;
  }
  await writeWebResponse(req, res, url, proto, webResponse);
}

const server = createServer(async (req, res) => {
  try {
    const originHint = String(req.headers.origin || req.headers.referer || '');
    const rawProto = String(
      req.headers['x-forwarded-proto'] || (originHint.startsWith('https://') ? 'https' : 'http'),
    ).split(',')[0].trim().toLowerCase();
    const proto = rawProto === 'https' ? 'https' : 'http';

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

    if (!/^[A-Za-z0-9.\-:\[\]]+$/.test(reqHost)) {
      sendJson(res, 400, { error: 'Permintaan tidak sah.' });
      return;
    }

    let url;
    try {
      url = new URL(req.url || '/', `${proto}://${reqHost}`);
    } catch {
      sendJson(res, 400, { error: 'URL permintaan tidak sah.' });
      return;
    }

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

    await serveStatic(url.pathname, req.method, res, proto);
  } catch (error) {
    console.error('Server error:', error);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    }
    res.end(JSON.stringify({ error: 'Ralat pelayan.' }));
  }
});

server.requestTimeout = 180_000;
server.headersTimeout = 30_000;
server.keepAliveTimeout = 10_000;

server.listen(port, host, () => {
  console.log(`Pusat Sumber Digital listening on http://${host}:${port}`);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Server] Received ${signal}, shutting down cleanly…`);
  server.close(async () => {
    if (activePool) await activePool.end().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

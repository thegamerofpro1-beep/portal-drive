const driveApi = 'https://www.googleapis.com/drive/v3';
const uploadApi = 'https://www.googleapis.com/upload/drive/v3';
export const driveScope = 'https://www.googleapis.com/auth/drive.file';
export const folderMime = 'application/vnd.google-apps.folder';

function validId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const retryableStatus = status => status === 429 || status === 502 || status === 503 || status === 504;

export async function exchangeGoogleToken(parameters, fetcher = fetch) {
  const response = await fetcher('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams(parameters), signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw Object.assign(new Error('Pengesahan Google Drive gagal.'), { code: 'drive_token_' + response.status });
  }
  const result = await response.json();
  if (!result.access_token || !Number.isFinite(result.expires_in)) throw new Error('Respons token Google Drive tidak lengkap.');
  return result;
}

export function driveApiClient(env, fetcher = fetch) {
  const { GOOGLE_DRIVE_CLIENT_ID: client_id, GOOGLE_DRIVE_CLIENT_SECRET: client_secret, GOOGLE_DRIVE_REFRESH_TOKEN: refresh_token } = env;
  if (!client_id || !client_secret || !refresh_token) throw new Error('Konfigurasi OAuth Google Drive tidak lengkap.');
  let token, validUntil = 0, refreshing;
  async function accessToken() {
    if (token && Date.now() < validUntil) return token;
    refreshing ??= exchangeGoogleToken({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' }, fetcher)
      .then(result => {
        token = result.access_token;
        validUntil = Date.now() + Math.max(0, result.expires_in - 60) * 1000;
        return token;
      }).finally(() => { refreshing = undefined; });
    return refreshing;
  }

  return async (path, { upload = false, allowMissing = false, ...options } = {}) => {
    const request = async () => fetcher((upload ? uploadApi : driveApi) + path, {
      ...options,
      signal: options.signal ?? AbortSignal.timeout(upload ? 60000 : 25000),
      headers: { ...options.headers, Authorization: 'Bearer ' + await accessToken() },
    });
    const canRetry = !upload && ['GET', 'DELETE', 'HEAD'].includes((options.method || 'GET').toUpperCase());
    let response = await request();
    if (response.status === 401) {
      await response.body?.cancel();
      validUntil = 0;
      response = await request();
    }
    if (canRetry && retryableStatus(response.status)) {
      await response.body?.cancel();
      await sleep(700);
      response = await request();
    }
    if (allowMissing && response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(new Error('Operasi storan Google Drive gagal.'), { code: 'drive_' + response.status });
    }
    return response;
  };
}

export function googleDriveStorage(env, fetcher = fetch) {
  const folder = env.GOOGLE_DRIVE_FOLDER_ID;
  if (!validId(folder)) throw new Error('ID folder Google Drive tidak sah.');
  const request = driveApiClient(env, fetcher);
  const filePath = id => {
    if (!validId(id)) throw new Error('ID fail Google Drive tidak sah.');
    return '/files/' + encodeURIComponent(id);
  };

  return {
    async createId() {
      const response = await request('/files/generateIds?count=1&space=drive');
      const { ids } = await response.json();
      if (!validId(ids?.[0])) throw new Error('Google Drive tidak memberikan ID fail.');
      return ids[0];
    },
    async put(id, body, name) {
      const boundary = 'portal-' + crypto.randomUUID();
      const metadata = JSON.stringify({ id, name, parents: [folder] });
      const multipart = new Blob([
        '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
        metadata,
        '\r\n--' + boundary + '\r\nContent-Type: application/octet-stream\r\n\r\n',
        body,
        '\r\n--' + boundary + '--\r\n',
      ]);
      const response = await request('/files?uploadType=multipart&fields=id', {
        upload: true, method: 'POST', body: multipart,
        headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      });
      const result = await response.json();
      if (result.id !== id) throw new Error('ID fail Google Drive tidak sepadan.');
    },
    async get(id) {
      const response = await request(filePath(id) + '?alt=media', { allowMissing: true });
      if (!response) return null;
      const bytes = response.headers.get('Content-Length');
      return { body: response.body, size: bytes === null ? undefined : Number(bytes) };
    },
    async delete(id) {
      const response = await request(filePath(id), { method: 'DELETE', allowMissing: true });
      await response?.body?.cancel();
    },
  };
}

export async function ensureDriveFolder(accessToken, fetcher = fetch) {
  if (!accessToken || typeof accessToken !== 'string') {
    throw Object.assign(new Error('Sila sambungkan akaun Google Drive terlebih dahulu.'), {
      status: 401,
      code: 'drive_auth_required',
      driveAuthRequired: true,
    });
  }

  const headers = { Authorization: 'Bearer ' + accessToken };
  const query = "mimeType='application/vnd.google-apps.folder' and appProperties has { key='portal' and value='pusat-sumber-digital' } and trashed=false";
  const searchRes = await fetcher(
    `${driveApi}/files?q=${encodeURIComponent(query)}&fields=files(id,name)&pageSize=1&spaces=drive`,
    { headers, signal: AbortSignal.timeout(15000) },
  );

  if (searchRes.status === 401 || searchRes.status === 403) {
    await searchRes.body?.cancel();
    throw Object.assign(new Error('Akses Google Drive tamat tempoh atau tidak dibenarkan. Sila sambung semula Google Drive.'), {
      status: 401,
      code: 'drive_auth_required',
      driveAuthRequired: true,
    });
  }
  if (!searchRes.ok) {
    await searchRes.body?.cancel();
    throw Object.assign(new Error('Gagal menyemak folder Google Drive.'), { status: 502, code: 'drive_' + searchRes.status });
  }

  const found = await searchRes.json();
  if (found.files?.[0]?.id && validId(found.files[0].id)) {
    return { id: found.files[0].id, name: found.files[0].name || 'Pusat Sumber Sains Sosial' };
  }

  const createRes = await fetcher(`${driveApi}/files?fields=id,name`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({
      name: 'Pusat Sumber Sains Sosial',
      mimeType: folderMime,
      appProperties: { portal: 'pusat-sumber-digital' },
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (createRes.status === 401 || createRes.status === 403) {
    await createRes.body?.cancel();
    throw Object.assign(new Error('Akses Google Drive tamat tempoh atau tidak dibenarkan. Sila sambung semula Google Drive.'), {
      status: 401,
      code: 'drive_auth_required',
      driveAuthRequired: true,
    });
  }
  if (!createRes.ok) {
    await createRes.body?.cancel();
    throw Object.assign(new Error('Gagal mencipta folder Google Drive.'), { status: 502, code: 'drive_' + createRes.status });
  }

  const created = await createRes.json();
  if (!validId(created?.id)) {
    throw Object.assign(new Error('Google Drive tidak memulangkan ID folder yang sah.'), { status: 502 });
  }
  return { id: created.id, name: created.name || 'Pusat Sumber Sains Sosial' };
}

export function bearerDriveStorage(accessToken, folderId, fetcher = fetch) {
  if (!accessToken || typeof accessToken !== 'string') {
    throw Object.assign(new Error('Sila sambungkan akaun Google Drive terlebih dahulu.'), {
      status: 401,
      code: 'drive_auth_required',
      driveAuthRequired: true,
    });
  }
  if (!validId(folderId)) {
    throw Object.assign(new Error('ID folder Google Drive tidak sah.'), { status: 500 });
  }

  const filePath = id => {
    if (!validId(id)) throw new Error('ID fail Google Drive tidak sah.');
    return '/files/' + encodeURIComponent(id);
  };

  async function request(path, { upload = false, allowMissing = false, ...options } = {}) {
    const canRetry = !upload && ['GET', 'DELETE', 'HEAD'].includes((options.method || 'GET').toUpperCase());
    const doFetch = () => fetcher((upload ? uploadApi : driveApi) + path, {
      ...options,
      signal: options.signal ?? AbortSignal.timeout(upload ? 60000 : 25000),
      headers: { ...options.headers, Authorization: 'Bearer ' + accessToken },
    });
    let response = await doFetch();
    if (canRetry && retryableStatus(response.status)) {
      await response.body?.cancel();
      await sleep(700);
      response = await doFetch();
    }
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      throw Object.assign(new Error('Sesi Google Drive tamat tempoh atau tiada kebenaran. Sila sambung semula dengan Google.'), {
        status: 401,
        code: 'drive_auth_required',
        driveAuthRequired: true,
      });
    }
    if (allowMissing && response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(new Error('Operasi storan Google Drive gagal (HTTP ' + response.status + ').'), {
        status: 502,
        code: 'drive_' + response.status,
      });
    }
    return response;
  }

  return {
    async createId() {
      const response = await request('/files/generateIds?count=1&space=drive');
      const { ids } = await response.json();
      if (!validId(ids?.[0])) throw new Error('Google Drive tidak memberikan ID fail.');
      return ids[0];
    },
    async put(id, body, name) {
      const boundary = 'portal-' + crypto.randomUUID();
      const metadata = JSON.stringify({
        id,
        name,
        parents: [folderId],
        appProperties: { portal: 'pusat-sumber-digital' },
      });
      const multipart = new Blob([
        '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
        metadata,
        '\r\n--' + boundary + '\r\nContent-Type: application/octet-stream\r\n\r\n',
        body,
        '\r\n--' + boundary + '--\r\n',
      ]);
      const response = await request('/files?uploadType=multipart&fields=id', {
        upload: true,
        method: 'POST',
        body: multipart,
        headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      });
      const result = await response.json();
      if (result.id !== id) throw new Error('ID fail Google Drive tidak sepadan.');
    },
    async get(id) {
      const response = await request(filePath(id) + '?alt=media', { allowMissing: true });
      if (!response) return null;
      const bytes = response.headers.get('Content-Length');
      return { body: response.body, size: bytes === null ? undefined : Number(bytes) };
    },
    async delete(id) {
      const response = await request(filePath(id), { method: 'DELETE', allowMissing: true });
      await response?.body?.cancel();
    },
  };
}

// In-memory fallback for legacy preview objects (prefixed with mem_)
export function memoryStorage() {
  const files = new Map();
  let totalBytes = 0;
  const maxMemoryBytes = 100 * 1024 * 1024;
  return {
    async createId() {
      return 'mem_' + crypto.randomUUID().replaceAll('-', '');
    },
    async put(id, body) {
      const bytes = body instanceof ArrayBuffer
        ? new Uint8Array(body)
        : new Uint8Array(await new Response(body).arrayBuffer());
      const prev = files.get(id)?.byteLength || 0;
      if (totalBytes - prev + bytes.byteLength > maxMemoryBytes) {
        throw Object.assign(new Error('Had storan sementara pelayan telah dicapai.'), { status: 507, code: 'memory_limit' });
      }
      totalBytes = totalBytes - prev + bytes.byteLength;
      files.set(id, bytes);
    },
    async get(id) {
      const bytes = files.get(id);
      if (!bytes) return null;
      return {
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        size: bytes.byteLength,
      };
    },
    async delete(id) {
      const prev = files.get(id);
      if (prev) {
        totalBytes = Math.max(0, totalBytes - prev.byteLength);
        files.delete(id);
      }
    },
  };
}
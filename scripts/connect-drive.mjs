import { createHash, randomBytes } from 'node:crypto';
import { access, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { driveApiClient, driveScope, exchangeGoogleToken, folderMime } from '../storage.js';

const input = process.argv[2];
if (!input) throw new Error('Penggunaan: npm run drive:connect -- LALUAN_FAIL_OAUTH_JSON');
const { installed } = JSON.parse(await readFile(input, 'utf8'));
if (!installed?.client_id || !installed.client_secret) {
  throw new Error('Gunakan fail JSON klien OAuth jenis Desktop app.');
}
const envPath = new URL('../.env.drive.local', import.meta.url);
try {
  await access(envPath);
  throw new Error('Fail .env.drive.local sudah wujud. Simpan salinan persendirian sebelum menyambung semula.');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const verifier = randomBytes(48).toString('base64url');
const state = randomBytes(24).toString('base64url');
const redirect = 'http://127.0.0.1:8793';
const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
authorize.search = new URLSearchParams({
  client_id: installed.client_id, redirect_uri: redirect,
  response_type: 'code', scope: driveScope, access_type: 'offline', prompt: 'consent select_account',
  code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  code_challenge_method: 'S256', state,
});

const code = await new Promise((resolve, reject) => {
  const server = createServer((req, res) => {
    const url = new URL(req.url, redirect);
    if (req.method !== 'GET' || url.pathname !== '/' || url.searchParams.get('state') !== state) {
      res.writeHead(400).end('Permintaan tidak sah.');
      return;
    }
    const result = url.searchParams.get('code');
    res.writeHead(result ? 200 : 400, {
      'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    }).end(result ? 'Kod diterima. Semak terminal untuk status sambungan.' : 'Akses Drive tidak diberikan.');
    clearTimeout(timer);
    server.close();
    if (result) resolve(result);
    else reject(new Error('Akses Google Drive tidak diberikan.'));
  });
  const timer = setTimeout(() => {
    server.close();
    reject(new Error('Tempoh pengesahan tamat. Jalankan arahan sekali lagi.'));
  }, 300000);
  server.once('error', error => { clearTimeout(timer); reject(error); });
  server.listen(8793, '127.0.0.1', () => console.log('Buka pautan Google ini dalam pelayar pada komputer yang sama:\n' + authorize.href));
});

const tokens = await exchangeGoogleToken({
  client_id: installed.client_id, client_secret: installed.client_secret, code, code_verifier: verifier,
  redirect_uri: redirect, grant_type: 'authorization_code',
});
if (!tokens.refresh_token || !tokens.scope?.split(' ').includes(driveScope)) {
  throw new Error('Google Drive tidak memberikan akses luar talian kepada fail portal.');
}
const env = {
  GOOGLE_DRIVE_CLIENT_ID: installed.client_id,
  GOOGLE_DRIVE_CLIENT_SECRET: installed.client_secret,
  GOOGLE_DRIVE_REFRESH_TOKEN: tokens.refresh_token,
};
const request = driveApiClient(env);
const existingFolder = process.env.GOOGLE_DRIVE_FOLDER_ID;
const folder = existingFolder
  ? await (await request('/files/' + encodeURIComponent(existingFolder) + '?fields=id,mimeType,appProperties,trashed')).json()
  : await (await request('/files?fields=id,mimeType,appProperties,trashed', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Pusat Sumber Sains Sosial', mimeType: folderMime, appProperties: { portal: 'pusat-sumber-digital' } }),
  })).json();
if (!folder.id || folder.trashed || folder.mimeType !== folderMime || folder.appProperties?.portal !== 'pusat-sumber-digital') {
  throw new Error('Folder mestilah folder aktif yang dicipta oleh portal.');
}
const accessList = await (await request('/files/' + encodeURIComponent(folder.id) + '/permissions?fields=permissions(role,type),nextPageToken')).json();
if (accessList.nextPageToken || !accessList.permissions?.length || accessList.permissions.some(permission => permission.role !== 'owner' || permission.type !== 'user')) {
  throw new Error('Folder Drive mestilah persendirian dengan akses untuk pemilik sahaja.');
}
env.GOOGLE_DRIVE_FOLDER_ID = folder.id;
await writeFile(envPath, Object.entries(env).map(([name,value]) => name + '=' + JSON.stringify(value)).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
console.log('Folder persendirian disahkan. Pembolehubah pelayan disimpan dalam .env.drive.local.');

import app from '../worker.js';
import { ensureSchema, postgresDatabase, supabasePool } from '../database.js';
import { googleDriveStorage } from '../storage.js';

let pool;
let services;
let ready;

async function initServices() {
  if (!pool) pool = supabasePool(process.env.SUPABASE_DATABASE_URL);
  if (!ready) {
    ready = ensureSchema(pool).catch((err) => {
      ready = null;
      throw err;
    });
  }
  await ready;
  services ??= {
    DB: postgresDatabase(pool),
    FILES: googleDriveStorage(process.env),
  };
  return services;
}

export default {
  async fetch(request) {
    try {
      const env = await initServices();
      const url = new URL(request.url);
      if (url.pathname === '/api/portal') {
        const target = url.searchParams.get('portalRoute');
        if (!target || !/^[a-zA-Z0-9/_-]+$/.test(target)) return new Response(null, { status: 404 });
        url.pathname = '/api/' + target;
        url.searchParams.delete('portalRoute');
        request = new Request(url, request);
      }
      if (url.pathname === '/api/health' && request.method === 'GET') {
        await pool.query('SELECT 1');
        return Response.json({ ok: true, db: 'postgres', drive: 'server' }, { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
      }
      return await app.fetch(request, env);
    } catch (error) {
      console.error('Portal unavailable', error.name, error.code);
      return Response.json({ error: 'Portal belum tersedia.' }, { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
    }
  },
};
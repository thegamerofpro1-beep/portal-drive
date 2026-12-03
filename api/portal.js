import app from '../worker.js';
import { postgresDatabase, supabasePool } from '../database.js';
import { googleDriveStorage, memoryStorage } from '../storage.js';

let services;
export default {
  async fetch(request) {
    try {
      const hasDrive = Boolean(
        process.env.GOOGLE_DRIVE_CLIENT_ID &&
        process.env.GOOGLE_DRIVE_CLIENT_SECRET &&
        process.env.GOOGLE_DRIVE_REFRESH_TOKEN &&
        process.env.GOOGLE_DRIVE_FOLDER_ID,
      );
      services ??= {
        DB: postgresDatabase(supabasePool(process.env.SUPABASE_DATABASE_URL)),
        FILES: hasDrive ? googleDriveStorage(process.env) : memoryStorage(),
      };
      const url = new URL(request.url);
      if (url.pathname === '/api/portal') {
        const target = url.searchParams.get('portalRoute');
        if (!target || !/^[a-zA-Z0-9/_-]+$/.test(target)) return new Response(null, { status: 404 });
        url.pathname = '/api/' + target;
        url.searchParams.delete('portalRoute');
        request = new Request(url, request);
      }
      return await app.fetch(request, services);
    } catch (error) {
      console.error('Portal unavailable', error.name, error.code);
      return Response.json({ error: 'Portal belum tersedia.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
  },
};
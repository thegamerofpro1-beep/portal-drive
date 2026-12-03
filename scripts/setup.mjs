import { readFile } from 'node:fs/promises';
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto';
import { supabasePool } from '../database.js';
const connectionString = process.env.SUPABASE_DATABASE_URL;
const pool = supabasePool(connectionString);
try {
  const schema = await readFile(new URL('../schema.sql',import.meta.url), 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(schema);
    await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
    const password = randomBytes(18).toString('base64url');
    const salt = randomBytes(16).toString('hex');
    const hash = pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex');
    const { rowCount } = await client.query(
      "INSERT INTO users(id,username,name,role,salt,hash) SELECT $1,'pentadbir','Pentadbir Sekolah','Pentadbir',$2,$3 WHERE NOT EXISTS(SELECT 1 FROM users)",
      [randomUUID(),salt,hash],
    );
    const { rows } = await client.query("SELECT 1 FROM users WHERE role='Pentadbir' AND active=1 LIMIT 1");
    if (!rows.length) throw new Error('Akaun pentadbir aktif diperlukan.');
    await client.query('COMMIT');
    if (rowCount) console.log('ID pengguna: pentadbir\nKata laluan awal: '+password);
    console.log('Pangkalan data tersedia.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
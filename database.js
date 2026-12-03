import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto';
import dns from 'node:dns';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

dns.setDefaultResultOrder('ipv4first');

export function postgresDatabase(pool) {
  async function transaction(operation) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL search_path TO portal, pg_catalog');
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    prepare(sql) {
      let param = 0;
      const query = sql.replaceAll('?', () => '$' + ++param);
      return {
        bind(...args) {
          async function execute(client) {
            const { rows, rowCount } = await client.query(query, args);
            return { results: rows, meta: { changes: rowCount } };
          }
          return {
            execute,
            all: () => transaction(execute),
            first: async () => (await transaction(execute)).results[0],
            run: () => transaction(execute),
          };
        },
      };
    },
    batch: statements => transaction(async client => {
      const result = [];
      for (const statement of statements) result.push(await statement.execute(client));
      return result;
    }),
  };
}

export function parseSupabaseConfig(connectionString, { stripPasswordBrackets = false } = {}) {
  if (!connectionString) throw new Error('SUPABASE_DATABASE_URL diperlukan.');
  const trimmed = String(connectionString).trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  const safeDecode = value => {
    try { return decodeURIComponent(value); } catch { return value; }
  };

  let url;
  try {
    url = new URL(trimmed);
    if (!url.hostname) throw new Error('Host pangkalan data tiada.');
  } catch {
    const schemeMatch = trimmed.match(/^(postgres(?:ql)?):\/\/(.*)$/i);
    if (!schemeMatch) throw new Error('Format SUPABASE_DATABASE_URL tidak sah.');
    const rest = schemeMatch[2];
    const qIdx = rest.indexOf('?');
    const beforeQuery = qIdx === -1 ? rest : rest.slice(0, qIdx);
    const query = qIdx === -1 ? '' : rest.slice(qIdx);
    const atIdx = beforeQuery.lastIndexOf('@');
    if (atIdx === -1) throw new Error('Format SUPABASE_DATABASE_URL tidak sah.');
    const userinfo = beforeQuery.slice(0, atIdx);
    const hostAndPath = beforeQuery.slice(atIdx + 1);
    const colonIdx = userinfo.indexOf(':');
    const rawUser = colonIdx === -1 ? userinfo : userinfo.slice(0, colonIdx);
    const rawPass = colonIdx === -1 ? '' : userinfo.slice(colonIdx + 1);
    url = new URL(`${schemeMatch[1]}://${hostAndPath}${query}`);
    url.username = safeDecode(rawUser);
    url.password = safeDecode(rawPass);
  }

  let password = safeDecode(url.password);
  const hasBracketedPassword = password.length > 2 && password.startsWith('[') && password.endsWith(']');
  if (stripPasswordBrackets && hasBracketedPassword) {
    password = password.slice(1, -1);
  }

  const ca = process.env.SUPABASE_CA_CERT;
  const ssl = ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false };
  return {
    hasBracketedPassword,
    config: {
      host: url.hostname,
      port: Number(url.port) || 5432,
      database: safeDecode(url.pathname.replace(/^\/+/, '')) || 'postgres',
      user: safeDecode(url.username) || 'postgres',
      password,
      ssl,
      max: 4,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 10000,
    },
  };
}

export function supabasePool(connectionString, options = {}) {
  const { config } = parseSupabaseConfig(connectionString, options);
  const pool = new pg.Pool(config);
  pool.on('error', error => console.log('[DB] Pool error:', error.code || error.name));
  return pool;
}

export async function ensureSchema(pool) {
  const client = await pool.connect();
  try {
    const check = await client.query("SELECT to_regclass('portal.settings') AS reg");
    if (check.rows[0]?.reg) return;
    const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
    await client.query('BEGIN');
    await client.query(schema);
    await client.query('LOCK TABLE portal.users IN SHARE ROW EXCLUSIVE MODE');
    const password = process.env.INITIAL_ADMIN_PASSWORD && process.env.INITIAL_ADMIN_PASSWORD.length >= 12
      ? process.env.INITIAL_ADMIN_PASSWORD
      : randomBytes(18).toString('base64url');
    const salt = randomBytes(16).toString('hex');
    const hash = pbkdf2Sync(password, salt, 100000, 32, 'sha256').toString('hex');
    const { rowCount } = await client.query(
      "INSERT INTO portal.users(id,username,name,role,salt,hash) SELECT $1,'pentadbir','Pentadbir Sekolah','Pentadbir',$2,$3 WHERE NOT EXISTS(SELECT 1 FROM portal.users)",
      [randomUUID(), salt, hash],
    );
    await client.query('COMMIT');
    if (rowCount) console.log('Pangkalan data disediakan. ID pengguna: pentadbir | Kata laluan awal: ' + password);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// In-memory mock fallback for local preview when SUPABASE_DATABASE_URL is not configured
export function memoryDatabase() {
  const adminPassword = process.env.DEMO_ADMIN_PASSWORD || 'pentadbir1234';
  const adminSalt = randomBytes(16).toString('hex');
  const adminHash = pbkdf2Sync(adminPassword, adminSalt, 100000, 32, 'sha256').toString('hex');

  let state = {
    users: [
      {
        id: randomUUID(),
        username: 'pentadbir',
        name: 'Pentadbir Sekolah',
        role: 'Pentadbir',
        hash: adminHash,
        salt: adminSalt,
        active: 1,
        reset_requested: 0,
        reset_hash: null,
        reset_until: null,
      },
    ],
    sessions: [],
    attempts: [],
    subjects: [
      { id: 1, name: 'Sejarah' },
      { id: 2, name: 'Pendidikan Moral' },
      { id: 3, name: 'Pendidikan Islam' },
      { id: 4, name: 'Geografi' },
    ],
    years: [
      { id: 1, name: '2024' },
      { id: 2, name: '2025' },
      { id: 3, name: '2026' },
      { id: 4, name: '2027' },
    ],
    categories: [
      { id: 1, name: 'RPH · Rancangan Pengajaran Harian' },
      { id: 2, name: 'RPT · Rancangan Pengajaran Tahunan' },
      { id: 3, name: 'DSKP · Dokumen Standard Kurikulum dan Pentaksiran' },
      { id: 4, name: 'Bahan Lain' },
    ],
    settings: { id: 1, max_mb: 4, quota: 9_000_000_000, school_logo: null, ts_logo: null },
    files: [],
    audit: [],
    seq: { subjects: 5, years: 5, categories: 5, audit: 1 },
  };

  function pgErr(code, message) {
    return Object.assign(new Error(message), { code });
  }

  function cloneRow(row) {
    return row ? { ...row } : row;
  }

  function checkFileWrite(db, record, isInsert) {
    if (isInsert) {
      const owner = db.users.find(u => u.id === record.owner && u.active === 1 && ['Pentadbir', 'GKMP'].includes(u.role));
      if (!owner) throw pgErr('P0001', 'forbidden');
    }
    const usedOther = db.files.filter(f => f.id !== record.id).reduce((sum, f) => sum + Number(f.bytes), 0);
    if (Number(record.bytes) > db.settings.quota - usedOther) throw pgErr('P0001', 'quota');
  }

  function checkTaxonomyRefs(db, subject, year, category) {
    if (!db.subjects.some(x => x.id === Number(subject))) throw pgErr('23503', 'subject');
    if (!db.years.some(x => x.id === Number(year))) throw pgErr('23503', 'year');
    if (!db.categories.some(x => x.id === Number(category))) throw pgErr('23503', 'category');
  }

  function filterFiles(db, whereClause, args) {
    const clauses = whereClause.split(' AND ').map(s => s.trim());
    let argIdx = 0;
    const predicates = [];
    for (const clause of clauses) {
      if (clause === 'deleted=?') {
        const expected = Number(args[argIdx++]);
        predicates.push(f => f.deleted === expected);
      } else if (/^(subject|year|category)=\?$/.test(clause)) {
        const field = clause.split('=')[0];
        const expected = Number(args[argIdx++]);
        predicates.push(f => Number(f[field]) === expected);
      } else if (clause === 'form=?') {
        const expected = String(args[argIdx++]);
        predicates.push(f => f.form === expected);
      } else if (clause.includes('strpos(lower(title)')) {
        const q = String(args[argIdx++]).toLowerCase();
        argIdx += 2;
        predicates.push(f =>
          f.title.toLowerCase().includes(q) ||
          f.filename.toLowerCase().includes(q) ||
          f.topic.toLowerCase().includes(q),
        );
      }
    }
    return { rows: db.files.filter(f => predicates.every(fn => fn(f))), consumed: argIdx };
  }

  function runStatement(db, rawSql, args) {
    const sql = rawSql.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('INSERT INTO attempts(key,count,until)')) {
      const [key, until] = args;
      let row = db.attempts.find(a => a.key === key);
      if (row) {
        row.count += 1;
      } else {
        row = { key, count: 1, until: Number(until) };
        db.attempts.push(row);
      }
      return { results: [{ count: row.count }], meta: { changes: 1 } };
    }
    if (sql === 'DELETE FROM attempts WHERE until<?') {
      const before = db.attempts.length;
      db.attempts = db.attempts.filter(a => a.until >= Number(args[0]));
      return { results: [], meta: { changes: before - db.attempts.length } };
    }
    if (sql === 'SELECT school_logo,ts_logo FROM settings WHERE id=1') {
      return { results: [{ school_logo: db.settings.school_logo, ts_logo: db.settings.ts_logo }], meta: { changes: 1 } };
    }
    if (sql === 'SELECT max_mb,quota FROM settings') {
      return { results: [{ max_mb: db.settings.max_mb, quota: db.settings.quota }], meta: { changes: 1 } };
    }
    if (sql === 'SELECT * FROM settings') {
      return { results: [cloneRow(db.settings)], meta: { changes: 1 } };
    }
    if (sql === 'UPDATE settings SET max_mb=?,quota=?') {
      db.settings.max_mb = Number(args[0]);
      db.settings.quota = Number(args[1]);
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'UPDATE settings SET school_logo=?' || sql === 'UPDATE settings SET ts_logo=?') {
      const col = sql.includes('school_logo') ? 'school_logo' : 'ts_logo';
      db.settings[col] = args[0];
      return { results: [], meta: { changes: 1 } };
    }

    if (sql === 'SELECT id,name FROM subjects ORDER BY id' || sql === 'SELECT * FROM subjects') {
      const rows = [...db.subjects].sort((a, b) => a.id - b.id).map(cloneRow);
      return { results: rows, meta: { changes: rows.length } };
    }
    if (sql.startsWith('SELECT s.*,count(f.id) AS count FROM subjects s')) {
      const rows = [...db.subjects].sort((a, b) => a.id - b.id).map(s => ({
        ...s,
        count: db.files.filter(f => f.subject === s.id && f.deleted === 0).length,
      }));
      return { results: rows, meta: { changes: rows.length } };
    }
    if (sql === 'SELECT * FROM years ORDER BY name DESC') {
      const rows = [...db.years].sort((a, b) => b.name.localeCompare(a.name)).map(cloneRow);
      return { results: rows, meta: { changes: rows.length } };
    }
    if (sql === 'SELECT * FROM years') {
      return { results: db.years.map(cloneRow), meta: { changes: db.years.length } };
    }
    if (sql === 'SELECT * FROM categories ORDER BY id' || sql === 'SELECT * FROM categories') {
      const rows = [...db.categories].sort((a, b) => a.id - b.id).map(cloneRow);
      return { results: rows, meta: { changes: rows.length } };
    }

    const taxDel = sql.match(/^DELETE FROM (subjects|years|categories) WHERE id=\?$/);
    if (taxDel) {
      const table = taxDel[1];
      const targetId = Number(args[0]);
      const fkField = table === 'subjects' ? 'subject' : table === 'years' ? 'year' : 'category';
      if (db.files.some(f => Number(f[fkField]) === targetId)) throw pgErr('23503', 'in use');
      const before = db[table].length;
      db[table] = db[table].filter(x => x.id !== targetId);
      return { results: [], meta: { changes: before - db[table].length } };
    }
    const taxUpd = sql.match(/^UPDATE (subjects|years|categories) SET name=\? WHERE id=\?$/);
    if (taxUpd) {
      const table = taxUpd[1];
      const [name, id] = args;
      const numId = Number(id);
      if (db[table].some(x => x.id !== numId && x.name === name)) throw pgErr('23505', 'duplicate');
      const item = db[table].find(x => x.id === numId);
      if (!item) return { results: [], meta: { changes: 0 } };
      item.name = name;
      return { results: [], meta: { changes: 1 } };
    }
    const taxIns = sql.match(/^INSERT INTO (subjects|years|categories)\(name\) VALUES\(\?\)$/);
    if (taxIns) {
      const table = taxIns[1];
      const [name] = args;
      if (db[table].some(x => x.name === name)) throw pgErr('23505', 'duplicate');
      db[table].push({ id: db.seq[table]++, name });
      return { results: [], meta: { changes: 1 } };
    }

    if (sql === 'SELECT * FROM users WHERE lower(username)=lower(?) AND active=1') {
      const q = String(args[0]).toLowerCase();
      const row = db.users.find(u => u.username.toLowerCase() === q && u.active === 1);
      return { results: row ? [cloneRow(row)] : [], meta: { changes: row ? 1 : 0 } };
    }
    if (sql === 'UPDATE users SET reset_requested=1 WHERE lower(username)=lower(?) AND active=1') {
      const q = String(args[0]).toLowerCase();
      let changes = 0;
      for (const u of db.users) {
        if (u.username.toLowerCase() === q && u.active === 1) {
          u.reset_requested = 1;
          changes++;
        }
      }
      return { results: [], meta: { changes } };
    }
    if (sql === 'SELECT id FROM users WHERE reset_hash=? AND active=1 AND reset_until>?') {
      const [secret, ts] = args;
      const row = db.users.find(u => u.reset_hash === secret && u.active === 1 && Number(u.reset_until) > Number(ts));
      return { results: row ? [{ id: row.id }] : [], meta: { changes: row ? 1 : 0 } };
    }
    if (sql === 'UPDATE users SET hash=?,salt=?,reset_hash=NULL,reset_until=NULL,reset_requested=0 WHERE id=? AND reset_hash=? AND reset_until>?') {
      const [h, salt, id, secret, ts] = args;
      const u = db.users.find(x => x.id === id && x.reset_hash === secret && Number(x.reset_until) > Number(ts));
      if (!u) return { results: [], meta: { changes: 0 } };
      u.hash = h;
      u.salt = salt;
      u.reset_hash = null;
      u.reset_until = null;
      u.reset_requested = 0;
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'SELECT hash,salt FROM users WHERE id=?') {
      const u = db.users.find(x => x.id === args[0]);
      return { results: u ? [{ hash: u.hash, salt: u.salt }] : [], meta: { changes: u ? 1 : 0 } };
    }
    if (sql === 'UPDATE users SET name=?,salt=?,hash=?,reset_hash=NULL,reset_until=NULL WHERE id=?') {
      const [name, salt, h, id] = args;
      const u = db.users.find(x => x.id === id);
      if (!u) return { results: [], meta: { changes: 0 } };
      u.name = name;
      u.salt = salt;
      u.hash = h;
      u.reset_hash = null;
      u.reset_until = null;
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'UPDATE users SET name=? WHERE id=?') {
      const [name, id] = args;
      const u = db.users.find(x => x.id === id);
      if (!u) return { results: [], meta: { changes: 0 } };
      u.name = name;
      return { results: [], meta: { changes: 1 } };
    }
    if (sql.startsWith('SELECT id,username,name,role,active,reset_requested FROM users WHERE')) {
      const q = String(args[0]).toLowerCase();
      const rows = db.users
        .filter(u => !q || u.username.toLowerCase().includes(q) || u.name.toLowerCase().includes(q))
        .sort((a, b) => b.reset_requested - a.reset_requested || a.name.localeCompare(b.name))
        .map(({ id, username, name, role, active, reset_requested }) => ({ id, username, name, role, active, reset_requested }));
      return { results: rows, meta: { changes: rows.length } };
    }
    if (sql === 'INSERT INTO users(id,name,username,role,salt,hash) VALUES(?,?,?,?,?,?)') {
      const [id, name, username, role, salt, h] = args;
      if (db.users.some(u => u.username.toLowerCase() === String(username).toLowerCase())) {
        throw pgErr('23505', 'duplicate username');
      }
      db.users.push({ id, name, username, role, salt, hash: h, active: 1, reset_requested: 0, reset_hash: null, reset_until: null });
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'SELECT * FROM users WHERE id=?') {
      const u = db.users.find(x => x.id === args[0]);
      return { results: u ? [cloneRow(u)] : [], meta: { changes: u ? 1 : 0 } };
    }
    if (sql === 'UPDATE users SET reset_hash=?,reset_until=?,reset_requested=0 WHERE id=?') {
      const [h, until, id] = args;
      const u = db.users.find(x => x.id === id);
      if (!u) return { results: [], meta: { changes: 0 } };
      u.reset_hash = h;
      u.reset_until = Number(until);
      u.reset_requested = 0;
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'UPDATE users SET role=?,active=?,reset_hash=NULL WHERE id=?') {
      const [role, active, id] = args;
      const u = db.users.find(x => x.id === id);
      if (!u) return { results: [], meta: { changes: 0 } };
      const nextActive = Number(active);
      if (u.role === 'Pentadbir' && u.active === 1 && (role !== 'Pentadbir' || nextActive === 0)) {
        if (!db.users.some(other => other.id !== u.id && other.role === 'Pentadbir' && other.active === 1)) {
          throw pgErr('P0001', 'last_admin');
        }
      }
      u.role = role;
      u.active = nextActive;
      u.reset_hash = null;
      return { results: [], meta: { changes: 1 } };
    }

    if (sql === 'DELETE FROM sessions WHERE expires<=?') {
      const before = db.sessions.length;
      db.sessions = db.sessions.filter(s => s.expires > Number(args[0]));
      return { results: [], meta: { changes: before - db.sessions.length } };
    }
    if (sql === 'INSERT INTO sessions VALUES(?,?,?)') {
      db.sessions.push({ token: args[0], user_id: args[1], expires: Number(args[2]) });
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'DELETE FROM sessions WHERE token=?') {
      const before = db.sessions.length;
      db.sessions = db.sessions.filter(s => s.token !== args[0]);
      return { results: [], meta: { changes: before - db.sessions.length } };
    }
    if (sql === 'DELETE FROM sessions WHERE user_id=?') {
      const before = db.sessions.length;
      db.sessions = db.sessions.filter(s => s.user_id !== args[0]);
      return { results: [], meta: { changes: before - db.sessions.length } };
    }
    if (sql === 'DELETE FROM sessions WHERE user_id=? AND token<>?') {
      const before = db.sessions.length;
      db.sessions = db.sessions.filter(s => !(s.user_id === args[0] && s.token !== args[1]));
      return { results: [], meta: { changes: before - db.sessions.length } };
    }
    if (sql.startsWith('SELECT u.id,u.name,u.username,u.role FROM users u JOIN sessions s')) {
      const [tokenHash, ts] = args;
      const sess = db.sessions.find(s => s.token === tokenHash && s.expires > Number(ts));
      const u = sess && db.users.find(x => x.id === sess.user_id && x.active === 1);
      return { results: u ? [{ id: u.id, name: u.name, username: u.username, role: u.role }] : [], meta: { changes: u ? 1 : 0 } };
    }

    if (sql === 'SELECT coalesce(sum(bytes),0) AS n FROM files') {
      const sum = db.files.reduce((acc, f) => acc + Number(f.bytes), 0);
      return { results: [{ n: sum }], meta: { changes: 1 } };
    }
    if (sql.startsWith('SELECT count(*) AS n FROM files WHERE ')) {
      const whereClause = sql.slice('SELECT count(*) AS n FROM files WHERE '.length);
      const { rows } = filterFiles(db, whereClause, args);
      return { results: [{ n: rows.length }], meta: { changes: 1 } };
    }
    if (sql.includes(' FROM files WHERE ') && sql.includes(' ORDER BY ') && sql.includes(' LIMIT 12 OFFSET ?')) {
      const whereStart = sql.indexOf(' FROM files WHERE ') + ' FROM files WHERE '.length;
      const orderStart = sql.indexOf(' ORDER BY ');
      const whereClause = sql.slice(whereStart, orderStart);
      const orderClause = sql.slice(orderStart + ' ORDER BY '.length, sql.indexOf(' LIMIT 12 OFFSET ?'));
      const { rows, consumed } = filterFiles(db, whereClause, args);
      const offset = Number(args[consumed]);
      const sorted = [...rows].sort((a, b) => {
        if (orderClause.startsWith('created ASC')) return a.created.localeCompare(b.created) || a.id.localeCompare(b.id);
        if (orderClause.startsWith('lower(title) ASC')) return a.title.toLowerCase().localeCompare(b.title.toLowerCase()) || a.id.localeCompare(b.id);
        return b.created.localeCompare(a.created) || a.id.localeCompare(b.id);
      });
      const pageRows = sorted.slice(offset, offset + 12).map(({ object, digest, owner, ...pub }) => ({ ...pub }));
      return { results: pageRows, meta: { changes: pageRows.length } };
    }
    if (sql.endsWith(',digest,object,owner FROM files')) {
      return { results: db.files.map(cloneRow), meta: { changes: db.files.length } };
    }
    if (sql === 'SELECT * FROM files WHERE id=?') {
      const f = db.files.find(x => x.id === args[0]);
      return { results: f ? [cloneRow(f)] : [], meta: { changes: f ? 1 : 0 } };
    }
    if (sql === 'SELECT id FROM files WHERE deleted=0 AND (digest=? OR lower(filename)=lower(?)) LIMIT 1') {
      const [digest, filename] = args;
      const f = db.files.find(x => x.deleted === 0 && (x.digest === digest || x.filename.toLowerCase() === String(filename).toLowerCase()));
      return { results: f ? [{ id: f.id }] : [], meta: { changes: f ? 1 : 0 } };
    }
    if (sql === 'UPDATE files SET deleted=1 WHERE id=?' || sql === 'UPDATE files SET deleted=0 WHERE id=?') {
      const f = db.files.find(x => x.id === args[0]);
      if (!f) return { results: [], meta: { changes: 0 } };
      f.deleted = sql.includes('deleted=1') ? 1 : 0;
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'DELETE FROM files WHERE id=? AND deleted=1') {
      const before = db.files.length;
      db.files = db.files.filter(x => !(x.id === args[0] && x.deleted === 1));
      return { results: [], meta: { changes: before - db.files.length } };
    }
    if (sql === 'UPDATE files SET title=?,subject=?,year=?,category=?,form=?,topic=?,description=? WHERE id=?') {
      const [title, subject, year, category, form, topic, description, id] = args;
      checkTaxonomyRefs(db, subject, year, category);
      const f = db.files.find(x => x.id === id);
      if (!f) return { results: [], meta: { changes: 0 } };
      Object.assign(f, { title, subject: Number(subject), year: Number(year), category: Number(category), form, topic, description });
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'UPDATE files SET filename=?,object=?,bytes=?,ext=?,digest=? WHERE id=? AND object=?') {
      const [filename, object, bytes, ext, digest, id, oldObject] = args;
      const f = db.files.find(x => x.id === id && x.object === oldObject);
      if (!f) return { results: [], meta: { changes: 0 } };
      checkFileWrite(db, { ...f, bytes: Number(bytes) }, false);
      Object.assign(f, { filename, object, bytes: Number(bytes), ext, digest });
      return { results: [], meta: { changes: 1 } };
    }
    if (sql.startsWith('INSERT INTO files(id,filename,object,bytes,ext,digest,owner,title,subject,year,category,form,topic,description)')) {
      const [id, filename, object, bytes, ext, digest, owner, title, subject, year, category, form, topic, description] = args;
      checkTaxonomyRefs(db, subject, year, category);
      const record = {
        id, filename, object, bytes: Number(bytes), ext, digest, owner, title,
        subject: Number(subject), year: Number(year), category: Number(category),
        form, topic, description, created: new Date().toISOString(), deleted: 0,
      };
      checkFileWrite(db, record, true);
      db.files.push(record);
      return { results: [], meta: { changes: 1 } };
    }

    if (sql === 'INSERT INTO audit(actor,action,detail) VALUES(?,?,?)') {
      db.audit.push({ id: db.seq.audit++, actor: args[0], action: args[1], detail: args[2], created: new Date().toISOString() });
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'SELECT * FROM audit ORDER BY id DESC LIMIT 50 OFFSET ?') {
      const offset = Number(args[0]);
      const rows = [...db.audit].sort((a, b) => b.id - a.id).slice(offset, offset + 50).map(cloneRow);
      return { results: rows, meta: { changes: rows.length } };
    }

    throw new Error('Unhandled mock SQL: ' + sql);
  }

  function transaction(fn) {
    const snapshot = structuredClone(state);
    try {
      return fn(state);
    } catch (error) {
      state = snapshot;
      throw error;
    }
  }

  return {
    prepare(sql) {
      return {
        bind(...args) {
          const execute = db => runStatement(db, sql, args);
          return {
            execute,
            all: async () => transaction(execute),
            first: async () => transaction(execute).results[0],
            run: async () => transaction(execute),
          };
        },
      };
    },
    batch: async statements => transaction(db => statements.map(statement => statement.execute(db))),
  };
}
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto';
import dns from 'node:dns';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { DEFAULT_CONNECT_LINKS, DEFAULT_HEADCOUNT_LINKS } from './public/catalog.js';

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
      keepAlive: true,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 15000,
      statement_timeout: 15000,
      query_timeout: 20000,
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
  const initPass = process.env.INITIAL_ADMIN_PASSWORD?.trim();
  const hasValidInitPass = Boolean(initPass && initPass.length >= 12);
  try {
    const check = await client.query("SELECT to_regclass('portal.settings') AS reg");
    if (check.rows[0]?.reg) {
      await client.query(`
        ALTER TABLE portal.settings ADD COLUMN IF NOT EXISTS admin_claimed integer NOT NULL DEFAULT 0;
        ALTER TABLE portal.settings DROP CONSTRAINT IF EXISTS settings_max_mb_check;
        ALTER TABLE portal.settings ALTER COLUMN max_mb SET DEFAULT 25;
        ALTER TABLE portal.settings ADD CONSTRAINT settings_max_mb_check CHECK (max_mb BETWEEN 1 AND 25);
        ALTER TABLE portal.settings DROP CONSTRAINT IF EXISTS settings_quota_check;
        ALTER TABLE portal.settings ALTER COLUMN quota TYPE bigint;
        ALTER TABLE portal.settings ALTER COLUMN quota SET DEFAULT 0;
        ALTER TABLE portal.settings ADD CONSTRAINT settings_quota_check CHECK (quota = 0 OR quota BETWEEN 1000000 AND 1000000000000);
        ALTER TABLE portal.files ADD COLUMN IF NOT EXISTS external_url text NOT NULL DEFAULT '';
        INSERT INTO portal.settings(id) VALUES(1) ON CONFLICT DO NOTHING;
        CREATE OR REPLACE FUNCTION portal.check_file_write() RETURNS trigger LANGUAGE plpgsql
        SET search_path TO portal, pg_catalog AS $fn$
        DECLARE q_limit BIGINT; used_other BIGINT;
        BEGIN
          IF TG_OP = 'INSERT' AND NOT EXISTS (
            SELECT 1 FROM users WHERE id=NEW.owner AND active=1 AND role IN ('Pentadbir','GKMP','Guru') FOR SHARE
          ) THEN RAISE EXCEPTION 'forbidden'; END IF;
          PERFORM 1 FROM settings WHERE id=1 FOR UPDATE;
          SELECT quota INTO q_limit FROM settings WHERE id=1;
          IF q_limit > 0 AND NEW.bytes > 0 THEN
            SELECT COALESCE(sum(bytes),0) INTO used_other FROM files WHERE id<>NEW.id;
            IF NEW.bytes > (q_limit - used_other) THEN RAISE EXCEPTION 'quota'; END IF;
          END IF;
          RETURN NEW;
        END
        $fn$;
        CREATE TABLE IF NOT EXISTS portal.gkmp_reviews(
          subject_id integer NOT NULL REFERENCES portal.subjects(id) ON DELETE CASCADE,
          year_name text NOT NULL,
          module_key text NOT NULL,
          reviewed integer NOT NULL DEFAULT 0 CHECK(reviewed IN (0,1)),
          status_override text NOT NULL DEFAULT 'auto' CHECK(status_override IN ('auto','lengkap','belum')),
          comment text NOT NULL DEFAULT '',
          reviewer_name text NOT NULL DEFAULT '',
          updated_at text NOT NULL DEFAULT '',
          PRIMARY KEY(subject_id, year_name, module_key)
        );
        CREATE TABLE IF NOT EXISTS portal.connect_links(
          id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          group_key text NOT NULL CHECK(group_key IN ('sekolah','headcount','portal')),
          title text NOT NULL,
          description text NOT NULL DEFAULT '',
          url text NOT NULL DEFAULT '',
          sort_order integer NOT NULL DEFAULT 0
        );
        ALTER TABLE portal.connect_links DROP CONSTRAINT IF EXISTS connect_links_group_key_check;
        ALTER TABLE portal.connect_links ADD CONSTRAINT connect_links_group_key_check CHECK(group_key IN ('sekolah','headcount','portal'));
        CREATE TABLE IF NOT EXISTS portal.headcount_links(
          subject_id integer NOT NULL REFERENCES portal.subjects(id) ON DELETE CASCADE,
          year_name text NOT NULL,
          form text NOT NULL CHECK(form IN ('1','2','3','4','5')),
          title text NOT NULL DEFAULT '',
          url text NOT NULL DEFAULT '',
          updated_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY(subject_id, year_name, form)
        );
      `);
      const customStorageAudit = await client.query("SELECT 1 FROM portal.audit WHERE action='Tetapan storan' LIMIT 1");
      if (!customStorageAudit.rowCount) {
        await client.query('UPDATE portal.settings SET max_mb=25, quota=0 WHERE id=1 AND max_mb=4 AND quota=9000000000');
      }
      const existingLinks = await client.query('SELECT count(*)::int AS n FROM portal.connect_links');
      if (!existingLinks.rows[0]?.n) {
        for (const item of DEFAULT_CONNECT_LINKS) {
          await client.query(
            'INSERT INTO portal.connect_links(group_key,title,description,url,sort_order) VALUES($1,$2,$3,$4,$5)',
            [item.group_key, item.title, item.description, item.url, item.sort_order],
          );
        }
      } else {
        const existingHc = await client.query("SELECT count(*)::int AS n FROM portal.connect_links WHERE group_key='headcount'");
        if (!existingHc.rows[0]?.n) {
          for (const item of DEFAULT_CONNECT_LINKS.filter(l => l.group_key === 'headcount')) {
            await client.query(
              'INSERT INTO portal.connect_links(group_key,title,description,url,sort_order) VALUES($1,$2,$3,$4,$5)',
              [item.group_key, item.title, item.description, item.url, item.sort_order],
            );
          }
        }
      }
      await client.query(
        "UPDATE portal.connect_links SET url=$1 WHERE title='LINK UPP' AND url=''",
        ['https://sites.google.com/moe-dl.edu.my/hctr2/2026?pli=1&authuser=0'],
      );
      await client.query(
        "UPDATE portal.connect_links SET url=$1 WHERE title='LINK SK@S' AND url=''",
        ['https://sites.google.com/moe-dl.edu.my/skpmtr2'],
      );
      for (const subjectName of ['Sejarah', 'Geografi', 'Pendidikan Islam', 'Pendidikan Moral', 'Pendidikan Jasmani dan Kesihatan (PJPK)', 'Pendidikan Seni Visual']) {
        await client.query('INSERT INTO portal.subjects(name) VALUES($1) ON CONFLICT (name) DO NOTHING', [subjectName]);
      }
      for (const yearName of ['2026', '2027', '2028', '2029', '2030']) {
        await client.query('INSERT INTO portal.years(name) VALUES($1) ON CONFLICT (name) DO NOTHING', [yearName]);
      }
      for (const modName of ['Pengurusan Panitia', 'Pengurusan Mesyuarat Panitia', 'Pengurusan Kurikulum & PdPc', 'Pengurusan Program & PLC', 'Pengurusan Pentaksiran & Peperiksaan']) {
        await client.query('INSERT INTO portal.categories(name) VALUES($1) ON CONFLICT (name) DO NOTHING', [modName]);
      }
      const existingPanitiaHc = await client.query('SELECT count(*)::int AS n FROM portal.headcount_links');
      if (!existingPanitiaHc.rows[0]?.n) {
        const subjRows = await client.query('SELECT id,name FROM portal.subjects');
        const resolveSubjId = defaultId => {
          const patterns = {
            1: 'sejarah',
            2: 'geografi',
            3: 'islam',
            4: 'moral',
            5: 'jasmani',
            6: 'seni',
          };
          const pat = patterns[defaultId];
          const found = subjRows.rows.find(r => r.name.toLowerCase().includes(pat));
          return found?.id || defaultId;
        };
        for (const hc of DEFAULT_HEADCOUNT_LINKS) {
          const sid = resolveSubjId(hc.subject_id);
          await client.query(
            'INSERT INTO portal.headcount_links(subject_id,year_name,form,title,url) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
            [sid, hc.year_name, hc.form, hc.title, hc.url],
          );
        }
      }
      const cfgRow = await client.query('SELECT admin_claimed FROM portal.settings WHERE id=1');
      const isClaimed = Boolean(cfgRow.rows[0]?.admin_claimed);
      if (hasValidInitPass) {
        const changed = await client.query(
          "SELECT 1 FROM portal.audit WHERE action='Tukar kata laluan' AND lower(actor)='pentadbir' LIMIT 1",
        );
        if (!changed.rowCount) {
          const salt = randomBytes(16).toString('hex');
          const hash = pbkdf2Sync(initPass, salt, 100000, 32, 'sha256').toString('hex');
          const upd = await client.query(
            "UPDATE portal.users SET salt=$1,hash=$2,active=1,role='Pentadbir',reset_hash=NULL,reset_until=NULL,reset_requested=0 WHERE lower(username)='pentadbir'",
            [salt, hash],
          );
          if (!upd.rowCount) {
            await client.query(
              "INSERT INTO portal.users(id,username,name,role,salt,hash) VALUES($1,'pentadbir','Pentadbir Sekolah','Pentadbir',$2,$3)",
              [randomUUID(), salt, hash],
            );
          }
        }
        await client.query('UPDATE portal.settings SET admin_claimed=1 WHERE id=1');
      } else if (!isClaimed) {
        const usage = await client.query(`
          SELECT (
            (SELECT count(*) FROM portal.sessions) +
            (SELECT count(*) FROM portal.audit) +
            (SELECT count(*) FROM portal.files) +
            (SELECT count(*) FROM portal.users WHERE lower(username)<>'pentadbir')
          )::int AS n
        `);
        if ((usage.rows[0]?.n || 0) > 0) {
          await client.query('UPDATE portal.settings SET admin_claimed=1 WHERE id=1');
        }
      }
      for (const acct of [
        { username: 'gkmp', name: 'Cikgu Logaswary (GKMP)', role: 'Pentadbir', password: process.env.GKMP_INIT_PASSWORD || 'pentadbir' },
        { username: 'guru star2', name: 'Guru STaR2', role: 'Guru', password: process.env.GURU_INIT_PASSWORD || 'Sains Sosial' },
      ]) {
        const exists = await client.query('SELECT 1 FROM portal.users WHERE lower(username)=lower($1) LIMIT 1', [acct.username]);
        if (!exists.rowCount) {
          const salt = randomBytes(16).toString('hex');
          const hash = pbkdf2Sync(acct.password, salt, 100000, 32, 'sha256').toString('hex');
          await client.query(
            'INSERT INTO portal.users(id,username,name,role,salt,hash,active) VALUES($1,$2,$3,$4,$5,$6,1)',
            [randomUUID(), acct.username, acct.name, acct.role, salt, hash],
          );
          if (acct.role === 'Pentadbir') {
            await client.query('UPDATE portal.settings SET admin_claimed=1 WHERE id=1');
          }
        }
      }
      return;
    }
    const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
    await client.query('BEGIN');
    await client.query(schema);
    await client.query('LOCK TABLE portal.users IN SHARE ROW EXCLUSIVE MODE');
    if (hasValidInitPass) {
      const salt = randomBytes(16).toString('hex');
      const hash = pbkdf2Sync(initPass, salt, 100000, 32, 'sha256').toString('hex');
      await client.query(
        "INSERT INTO portal.users(id,username,name,role,salt,hash) SELECT $1,'pentadbir','Pentadbir Sekolah','Pentadbir',$2,$3 WHERE NOT EXISTS(SELECT 1 FROM portal.users)",
        [randomUUID(), salt, hash],
      );
      await client.query('UPDATE portal.settings SET admin_claimed=1 WHERE id=1');
    } else {
      await client.query(
        "INSERT INTO portal.users(id,username,name,role,salt,hash) SELECT $1,'pentadbir','Pentadbir Sekolah','Pentadbir','locked','!' WHERE NOT EXISTS(SELECT 1 FROM portal.users)",
        [randomUUID()],
      );
    }
    for (const acct of [
      { username: 'gkmp', name: 'Cikgu Logaswary (GKMP)', role: 'Pentadbir', password: process.env.GKMP_INIT_PASSWORD || 'pentadbir' },
      { username: 'guru star2', name: 'Guru STaR2', role: 'Guru', password: process.env.GURU_INIT_PASSWORD || 'Sains Sosial' },
    ]) {
      const salt = randomBytes(16).toString('hex');
      const hash = pbkdf2Sync(acct.password, salt, 100000, 32, 'sha256').toString('hex');
      await client.query(
        'INSERT INTO portal.users(id,username,name,role,salt,hash,active) SELECT $1,$2,$3,$4,$5,$6,1 WHERE NOT EXISTS(SELECT 1 FROM portal.users WHERE lower(username)=lower($2))',
        [randomUUID(), acct.username, acct.name, acct.role, salt, hash],
      );
    }
    await client.query('UPDATE portal.settings SET admin_claimed=1 WHERE id=1');
    await client.query('COMMIT');
    console.log('[DB] Skema pangkalan data portal disediakan.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// In-memory mock fallback for local preview when SUPABASE_DATABASE_URL is not configured
export function memoryDatabase({ needsSetup = false } = {}) {
  const adminPassword = process.env.DEMO_ADMIN_PASSWORD || 'pentadbir1234';
  const adminSalt = needsSetup ? 'locked' : randomBytes(16).toString('hex');
  const adminHash = needsSetup ? '!' : pbkdf2Sync(adminPassword, adminSalt, 100000, 32, 'sha256').toString('hex');

  const makeSeedUser = (username, name, role, pwd) => {
    const salt = randomBytes(16).toString('hex');
    return {
      id: randomUUID(),
      username,
      name,
      role,
      hash: pbkdf2Sync(pwd, salt, 100000, 32, 'sha256').toString('hex'),
      salt,
      active: 1,
      reset_requested: 0,
      reset_hash: null,
      reset_until: null,
    };
  };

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
      ...(needsSetup ? [] : [
        makeSeedUser('gkmp', 'Cikgu Logaswary (GKMP)', 'Pentadbir', process.env.GKMP_INIT_PASSWORD || 'pentadbir'),
        makeSeedUser('guru star2', 'Guru STaR2', 'Guru', process.env.GURU_INIT_PASSWORD || 'Sains Sosial'),
      ]),
    ],
    sessions: [],
    attempts: [],
    subjects: [
      { id: 1, name: 'Sejarah' },
      { id: 2, name: 'Geografi' },
      { id: 3, name: 'Pendidikan Islam' },
      { id: 4, name: 'Pendidikan Moral' },
      { id: 5, name: 'Pendidikan Jasmani dan Kesihatan (PJPK)' },
      { id: 6, name: 'Pendidikan Seni Visual' },
    ],
    years: [
      { id: 1, name: '2026' },
      { id: 2, name: '2027' },
      { id: 3, name: '2028' },
      { id: 4, name: '2029' },
      { id: 5, name: '2030' },
    ],
    categories: [
      { id: 1, name: 'Pengurusan Panitia' },
      { id: 2, name: 'Pengurusan Mesyuarat Panitia' },
      { id: 3, name: 'Pengurusan Kurikulum & PdPc' },
      { id: 4, name: 'Pengurusan Program & PLC' },
      { id: 5, name: 'Pengurusan Pentaksiran & Peperiksaan' },
    ],
    settings: { id: 1, max_mb: 25, quota: 0, school_logo: null, ts_logo: null, admin_claimed: needsSetup ? 0 : 1 },
    files: [],
    audit: [],
    gkmp_reviews: [],
    connect_links: DEFAULT_CONNECT_LINKS.map(item => ({ ...item })),
    headcount_links: DEFAULT_HEADCOUNT_LINKS.map(item => ({ ...item, updated_at: new Date().toISOString() })),
    seq: { subjects: 7, years: 6, categories: 6, audit: 1, connect_links: 20 },
  };

  function pgErr(code, message) {
    return Object.assign(new Error(message), { code });
  }

  function cloneRow(row) {
    return row ? { ...row } : row;
  }

  function checkFileWrite(db, record, isInsert) {
    if (isInsert) {
      const owner = db.users.find(u => u.id === record.owner && u.active === 1 && ['Pentadbir', 'GKMP', 'Guru'].includes(u.role));
      if (!owner) throw pgErr('P0001', 'forbidden');
    }
    if (Number(db.settings.quota) > 0 && Number(record.bytes) > 0) {
      const usedOther = db.files.filter(f => f.id !== record.id).reduce((sum, f) => sum + Number(f.bytes), 0);
      if (Number(record.bytes) > Number(db.settings.quota) - usedOther) throw pgErr('P0001', 'quota');
    }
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
      } else if (clause === 'topic=?') {
        const expected = String(args[argIdx++]);
        predicates.push(f => f.topic === expected);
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
    if (sql === 'SELECT school_logo,ts_logo,admin_claimed FROM settings WHERE id=1') {
      return { results: [{ school_logo: db.settings.school_logo, ts_logo: db.settings.ts_logo, admin_claimed: db.settings.admin_claimed }], meta: { changes: 1 } };
    }
    if (sql === 'SELECT admin_claimed FROM settings WHERE id=1') {
      return { results: [{ admin_claimed: db.settings.admin_claimed }], meta: { changes: 1 } };
    }
    if (sql === 'UPDATE settings SET admin_claimed=1 WHERE id=1 AND admin_claimed=0') {
      if (db.settings.admin_claimed === 1) return { results: [], meta: { changes: 0 } };
      db.settings.admin_claimed = 1;
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'UPDATE settings SET admin_claimed=0 WHERE id=1') {
      db.settings.admin_claimed = 0;
      return { results: [], meta: { changes: 1 } };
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
    if (sql === 'UPDATE settings SET school_logo=NULL' || sql === 'UPDATE settings SET ts_logo=NULL') {
      const col = sql.includes('school_logo') ? 'school_logo' : 'ts_logo';
      db.settings[col] = null;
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
    if (sql === "SELECT id,username,name,role FROM users WHERE lower(username)='pentadbir'") {
      const u = db.users.find(x => x.username.toLowerCase() === 'pentadbir');
      return { results: u ? [{ id: u.id, username: u.username, name: u.name, role: u.role }] : [], meta: { changes: u ? 1 : 0 } };
    }
    if (sql === "UPDATE users SET name=?,salt=?,hash=?,active=1,role='Pentadbir',reset_hash=NULL,reset_until=NULL,reset_requested=0 WHERE id=?") {
      const [name, salt, h, id] = args;
      const u = db.users.find(x => x.id === id);
      if (!u) return { results: [], meta: { changes: 0 } };
      u.name = name;
      u.salt = salt;
      u.hash = h;
      u.active = 1;
      u.role = 'Pentadbir';
      u.reset_hash = null;
      u.reset_until = null;
      u.reset_requested = 0;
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
    if (sql === 'UPDATE files SET title=?,subject=?,year=?,category=?,form=?,topic=?,description=?,external_url=?,filename=? WHERE id=?') {
      const [title, subject, year, category, form, topic, description, external_url, filename, id] = args;
      checkTaxonomyRefs(db, subject, year, category);
      const f = db.files.find(x => x.id === id);
      if (!f) return { results: [], meta: { changes: 0 } };
      Object.assign(f, { title, subject: Number(subject), year: Number(year), category: Number(category), form, topic, description, external_url: external_url || '', filename: filename || f.filename });
      return { results: [], meta: { changes: 1 } };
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
    if (sql.startsWith('INSERT INTO files(id,filename,object,bytes,ext,digest,owner,title,subject,year,category,form,topic,description,external_url)')) {
      const [id, filename, object, bytes, ext, digest, owner, title, subject, year, category, form, topic, description, external_url] = args;
      checkTaxonomyRefs(db, subject, year, category);
      const record = {
        id, filename, object, bytes: Number(bytes), ext, digest, owner, title,
        subject: Number(subject), year: Number(year), category: Number(category),
        form, topic, description, external_url: external_url || '', created: new Date().toISOString(), deleted: 0,
      };
      checkFileWrite(db, record, true);
      db.files.push(record);
      return { results: [], meta: { changes: 1 } };
    }
    if (sql.startsWith('INSERT INTO files(id,filename,object,bytes,ext,digest,owner,title,subject,year,category,form,topic,description)')) {
      const [id, filename, object, bytes, ext, digest, owner, title, subject, year, category, form, topic, description] = args;
      checkTaxonomyRefs(db, subject, year, category);
      const record = {
        id, filename, object, bytes: Number(bytes), ext, digest, owner, title,
        subject: Number(subject), year: Number(year), category: Number(category),
        form, topic, description, external_url: '', created: new Date().toISOString(), deleted: 0,
      };
      checkFileWrite(db, record, true);
      db.files.push(record);
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'SELECT subject,year,bytes,ext,deleted FROM files') {
      const rows = db.files.map(({ subject, year, bytes, ext, deleted }) => ({ subject, year, bytes, ext, deleted }));
      return { results: rows, meta: { changes: rows.length } };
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

    if (sql === 'SELECT id,group_key,title,description,url,sort_order FROM connect_links ORDER BY group_key DESC,sort_order ASC,id ASC') {
      const rows = [...db.connect_links]
        .sort((a, b) => b.group_key.localeCompare(a.group_key) || a.sort_order - b.sort_order || a.id - b.id)
        .map(cloneRow);
      return { results: rows, meta: { changes: rows.length } };
    }
    if (sql === 'INSERT INTO connect_links(group_key,title,description,url,sort_order) VALUES(?,?,?,?,?)') {
      const [group_key, title, description, url, sort_order] = args;
      db.connect_links.push({ id: db.seq.connect_links++, group_key, title, description, url, sort_order: Number(sort_order) || 0 });
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'UPDATE connect_links SET group_key=?,title=?,description=?,url=? WHERE id=?') {
      const [group_key, title, description, url, id] = args;
      const item = db.connect_links.find(x => x.id === Number(id));
      if (!item) return { results: [], meta: { changes: 0 } };
      Object.assign(item, { group_key, title, description, url });
      return { results: [], meta: { changes: 1 } };
    }
    if (sql === 'DELETE FROM connect_links WHERE id=?') {
      const before = db.connect_links.length;
      db.connect_links = db.connect_links.filter(x => x.id !== Number(args[0]));
      return { results: [], meta: { changes: before - db.connect_links.length } };
    }

    if (sql === 'SELECT id,name FROM years WHERE name=?') {
      const row = db.years.find(y => y.name === String(args[0]));
      return { results: row ? [cloneRow(row)] : [], meta: { changes: row ? 1 : 0 } };
    }
    if (sql.startsWith('SELECT id,title,filename,bytes,ext,subject,year,category,form,topic,description,') && sql.includes('FROM files WHERE deleted=0 AND subject=? AND year=? ORDER BY created DESC,id')) {
      const [subject, year] = args;
      const rows = db.files
        .filter(f => f.deleted === 0 && Number(f.subject) === Number(subject) && Number(f.year) === Number(year))
        .sort((a, b) => b.created.localeCompare(a.created) || a.id.localeCompare(b.id))
        .map(({ object, digest, owner, ...pub }) => ({ ...pub }));
      return { results: rows, meta: { changes: rows.length } };
    }
    if (sql === 'SELECT id,subject,year,category,form,topic,title,filename,created FROM files WHERE deleted=0 AND year=?') {
      const year = Number(args[0]);
      const rows = db.files
        .filter(f => f.deleted === 0 && Number(f.year) === year)
        .map(({ id, subject, year: yr, category, form, topic, title, filename, created }) => ({
          id, subject, year: yr, category, form, topic, title, filename, created,
        }));
      return { results: rows, meta: { changes: rows.length } };
    }
    if (sql === 'SELECT subject_id,year_name,module_key,reviewed,status_override,comment,reviewer_name,updated_at FROM gkmp_reviews WHERE year_name=?') {
      const yearName = String(args[0]);
      const rows = db.gkmp_reviews.filter(r => r.year_name === yearName).map(cloneRow);
      return { results: rows, meta: { changes: rows.length } };
    }
    if (sql.startsWith('INSERT INTO gkmp_reviews(subject_id,year_name,module_key,reviewed,status_override,comment,reviewer_name,updated_at)')) {
      const [subject_id, year_name, module_key, reviewed, status_override, comment, reviewer_name, updated_at] = args;
      const sid = Number(subject_id);
      if (!db.subjects.some(s => s.id === sid)) throw pgErr('23503', 'subject');
      const existing = db.gkmp_reviews.find(r => r.subject_id === sid && r.year_name === String(year_name) && r.module_key === String(module_key));
      if (existing) {
        Object.assign(existing, { reviewed: Number(reviewed), status_override, comment, reviewer_name, updated_at });
      } else {
        db.gkmp_reviews.push({ subject_id: sid, year_name: String(year_name), module_key: String(module_key), reviewed: Number(reviewed), status_override, comment, reviewer_name, updated_at });
      }
      return { results: [], meta: { changes: 1 } };
    }

    if (sql === 'SELECT subject_id,year_name,form,title,url,updated_at FROM headcount_links WHERE subject_id=? AND year_name=? ORDER BY form DESC') {
      const [subjectId, yearName] = args;
      const rows = db.headcount_links
        .filter(h => Number(h.subject_id) === Number(subjectId) && h.year_name === String(yearName))
        .sort((a, b) => String(b.form).localeCompare(String(a.form)))
        .map(cloneRow);
      return { results: rows, meta: { changes: rows.length } };
    }
    if (sql.startsWith('INSERT INTO headcount_links(subject_id,year_name,form,title,url,updated_at)')) {
      const [subject_id, year_name, form, title, url, updated_at] = args;
      const sid = Number(subject_id);
      if (!db.subjects.some(s => s.id === sid)) throw pgErr('23503', 'subject');
      const existing = db.headcount_links.find(h => h.subject_id === sid && h.year_name === String(year_name) && h.form === String(form));
      if (existing) {
        Object.assign(existing, { title, url, updated_at });
      } else {
        db.headcount_links.push({ subject_id: sid, year_name: String(year_name), form: String(form), title, url, updated_at });
      }
      return { results: [], meta: { changes: 1 } };
    }

    if (sql === 'SELECT * FROM gkmp_reviews') {
      return { results: db.gkmp_reviews.map(cloneRow), meta: { changes: db.gkmp_reviews.length } };
    }
    if (sql === 'SELECT * FROM connect_links ORDER BY id') {
      return { results: [...db.connect_links].sort((a, b) => a.id - b.id).map(cloneRow), meta: { changes: db.connect_links.length } };
    }
    if (sql === 'SELECT * FROM headcount_links ORDER BY subject_id,year_name,form') {
      const rows = [...db.headcount_links].sort((a, b) => a.subject_id - b.subject_id || a.year_name.localeCompare(b.year_name) || a.form.localeCompare(b.form)).map(cloneRow);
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
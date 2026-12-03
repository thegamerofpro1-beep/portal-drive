import pg from 'pg';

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

export function supabasePool(connectionString) {
  if (!connectionString) throw new Error('SUPABASE_DATABASE_URL diperlukan.');
  const url = new URL(connectionString);
  for (const parameter of ['sslmode','sslrootcert','sslcert','sslkey']) url.searchParams.delete(parameter);
  return new pg.Pool({ connectionString: url.href, ssl: { rejectUnauthorized: true }, max: 4, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000 });
}
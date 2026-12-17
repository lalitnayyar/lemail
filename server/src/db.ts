import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { config } from './config';

const { Pool } = pg;
export const pool = new Pool({ connectionString: config.databaseUrl });

export async function query<T extends pg.QueryResultRow = any>(
  text: string, params?: any[],
): Promise<pg.QueryResult<T>> {
  return pool.query<T>(text, params);
}

export async function migrate(): Promise<void> {
  await query(`CREATE TABLE IF NOT EXISTS _migrations (
    id serial PRIMARY KEY, name text UNIQUE NOT NULL, applied_at timestamptz DEFAULT now())`);
  const dir = path.join(__dirname, '..', 'migrations');
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    const done = await query('SELECT 1 FROM _migrations WHERE name=$1', [f]);
    if (done.rowCount) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    await query('BEGIN');
    try {
      await query(sql);
      await query('INSERT INTO _migrations(name) VALUES($1)', [f]);
      await query('COMMIT');
      console.log(`[db] applied migration ${f}`);
    } catch (e) {
      await query('ROLLBACK');
      throw e;
    }
  }
}

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { Pool } from 'pg';

/**
 * Database PostgreSQL sementara untuk pengujian e2e.
 * PGlite (Postgres WASM) dijalankan sebagai server TCP lokal, lalu backend
 * NestJS terhubung lewat DATABASE_URL persis seperti ke Supabase.
 */
export interface TestDatabase {
  url: string;
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  stop: () => Promise<void>;
}

export async function startTestDatabase(): Promise<TestDatabase> {
  const pglite = await PGlite.create();
  const server = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1', maxConnections: 10 });
  await server.start();
  // PGLiteSocketServer menyimpan server net.Server pada field `server` (privat di tipe).
  const netServer = (server as unknown as { server: { address(): { port: number } } }).server;
  const address = netServer.address();
  const url = `postgres://postgres:postgres@127.0.0.1:${address.port}/postgres`;

  const dir = join(__dirname, '..', 'supabase', 'migrations');
  const files = readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  for (const file of files) {
    await pglite.exec(readFileSync(join(dir, file), 'utf8'));
  }

  const pool = new Pool({ connectionString: url, ssl: false, max: 3 });
  return {
    url,
    query: async (sql, params = []) => pool.query(sql, params),
    stop: async () => {
      await pool.end();
      await server.stop();
      await pglite.close();
    },
  };
}

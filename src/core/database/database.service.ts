import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, QueryResult, QueryResultRow, types } from 'pg';

// pg mengembalikan kolom numeric & bigint sebagai string; kita ubah ke number
// agar respons JSON konsisten (z-score, berat, tinggi, jumlah).
types.setTypeParser(1700, (value) => (value === null ? null : Number(value))); // numeric
types.setTypeParser(20, (value) => (value === null ? null : Number(value))); // int8/bigint

/**
 * Koneksi PostgreSQL (Supabase Postgres) untuk seluruh modul backend.
 *
 * Lingkungan produksi : isi DATABASE_URL dengan connection string Supabase
 *                      (Transaction/Session pooler) dan DATABASE_SSL=true.
 * Lingkungan lokal    : bisa memakai PostgreSQL lokal / PGlite (DATABASE_SSL=false).
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;

  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error(
        'DATABASE_URL belum diatur. Salin backend/.env.example menjadi backend/.env lalu isi connection string Supabase.',
      );
    }
    const sslEnabled = process.env.DATABASE_SSL !== 'false';
    this.pool = new Pool({
      connectionString,
      ssl: sslEnabled ? { rejectUnauthorized: false } : undefined,
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      idleTimeoutMillis: 10_000,
    });
    this.pool.on('error', (error) => {
      this.logger.error(`Koneksi database error: ${error.message}`);
    });
  }

  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, params);
  }

  async transaction<T>(handler: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await handler(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}

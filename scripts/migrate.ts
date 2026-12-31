import 'dotenv/config';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

// Terapkan semua berkas SQL di supabase/migrations (urut nama berkas).
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL belum diatur di .env');
  const pool = new Pool({
    connectionString: url,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
  const dir = join(__dirname, '..', 'supabase', 'migrations');
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const client = await pool.connect();
  try {
    for (const file of files) {
      // eslint-disable-next-line no-console
      console.log('Menjalankan migrasi:', file);
      const sql = readFileSync(join(dir, file), 'utf8');
      await client.query(sql);
    }
    // eslint-disable-next-line no-console
    console.log('Semua migrasi selesai.');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('Migrasi gagal:', error);
  process.exit(1);
});

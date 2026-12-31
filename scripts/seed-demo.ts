import 'dotenv/config';
import { DatabaseService } from '../src/core/database/database.service';
import { seedDemo } from '../src/core/database/seed';

async function main() {
  const db = new DatabaseService();
  try {
    const ringkasan = await seedDemo(db);
    // eslint-disable-next-line no-console
    console.log('Seed demo selesai:', JSON.stringify(ringkasan, null, 2));
  } finally {
    await db.onModuleDestroy();
  }
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('Seed gagal:', error);
  process.exit(1);
});

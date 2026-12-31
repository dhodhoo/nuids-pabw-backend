import { createHash, randomBytes } from 'node:crypto';

// Token acak 32 byte untuk tautan aktivasi/ajakan/reset; hanya hash SHA-256 yang disimpan.
export function buatTokenAcak(): string {
  return randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function frontendUrl(): string {
  return process.env.FRONTEND_URL ?? 'http://localhost:5173';
}

// Di mode demo/pengujian, tautan aktivasi juga dikembalikan ke API agar bisa
// ditampilkan di UI (karena EmailService masih mock).
export function bolehTampilkanTautanDemo(): boolean {
  return process.env.ALLOW_DEV_RESET_TOKEN === 'true';
}

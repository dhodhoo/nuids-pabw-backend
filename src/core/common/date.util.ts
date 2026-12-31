// Utilitas tanggal bersama. Semua tanggal disimpan sebagai DATE (YYYY-MM-DD)
// dan "hari ini" dihitung pada zona waktu Posyandu (default Asia/Jakarta).

export function todayString(timeZone = process.env.APP_TIMEZONE ?? 'Asia/Jakarta'): string {
  // en-CA memakai format YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function parseDateOnly(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function diffDays(from: string, to: string): number {
  return Math.round((parseDateOnly(to).getTime() - parseDateOnly(from).getTime()) / 86_400_000);
}

export function addDays(value: string, days: number): string {
  const date = parseDateOnly(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function umurHari(tanggalLahir: string, tanggalUkur: string): number {
  return diffDays(tanggalLahir, tanggalUkur);
}

export function umurBulan(tanggalLahir: string, tanggalAcuan: string): number {
  return Math.floor(umurHari(tanggalLahir, tanggalAcuan) / 30.4375);
}

export function umurTeks(tanggalLahir: string, tanggalAcuan: string): string {
  const bulan = umurBulan(tanggalLahir, tanggalAcuan);
  if (bulan < 1) {
    const hari = Math.max(0, umurHari(tanggalLahir, tanggalAcuan));
    return `${hari} hari`;
  }
  return `${bulan} bulan`;
}

export function inisial(nama: string): string {
  return nama
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((kata) => kata.charAt(0).toUpperCase())
    .join('');
}

// Format z-score untuk teks: "−2,31 SD" (tanda minus unicode, desimal koma).
export function formatZ(z: number): string {
  const rounded = Math.round(z * 100) / 100;
  const teks = Math.abs(rounded).toFixed(2).replace('.', ',');
  const tanda = rounded < 0 ? '−' : rounded > 0 ? '+' : '';
  return `${tanda}${teks} SD`;
}

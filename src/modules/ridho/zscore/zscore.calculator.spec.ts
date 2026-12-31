import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  cariLms,
  hitungZScore,
  klasifikasiIndeks,
  lmsToZ,
  nilaiPadaZ,
  sesuaikanTinggi,
  tentukanAlert,
} from './zscore.calculator';
import type { LmsTables } from './zscore.types';

// Muat tabel LMS dari JSON hasil generate (sama dengan isi tabel_z_score di Supabase).
const data = JSON.parse(
  readFileSync(join(__dirname, 'data', 'lms-permenkes-2-2020-v1.json'), 'utf8'),
) as {
  versi: string;
  tabel: { indikator: string; jenisKelamin: string; xAxis: string; start: number; step: number; rows: number[][] }[];
};
const tables: LmsTables = {
  versi: data.versi,
  tabel: Object.fromEntries(
    data.tabel.map((t) => [
      `${t.indikator}:${t.jenisKelamin}:${t.xAxis}`,
      { xAxis: t.xAxis as 'day' | 'length' | 'height', start: t.start, step: t.step, rows: t.rows },
    ]),
  ),
};

describe('Z-score engine (WHO LMS, Permenkes No. 2/2020)', () => {
  it('menghitung z-score LMS dengan benar pada median (z = 0)', () => {
    expect(lmsToZ(10, 1, 10, 0.1)).toBeCloseTo(0, 10);
  });

  it('menggunakan cabang logaritmik saat L = 0', () => {
    expect(lmsToZ(10, 0, 10, 0.1)).toBeCloseTo(0, 10);
  });

  it('nilaiPadaZ adalah kebalikan lmsToZ', () => {
    for (const z of [-3, -2, 0, 2, 3]) {
      const nilai = nilaiPadaZ(z, 1.2, 60, 0.05);
      expect(lmsToZ(nilai, 1.2, 60, 0.05)).toBeCloseTo(z, 8);
    }
  });

  it('cariLms melakukan interpolasi linier', () => {
    const table = { xAxis: 'day' as const, start: 0, step: 1, rows: [[1, 2, 0.1], [2, 4, 0.2]] };
    expect(cariLms(table, 0.5)).toEqual([1.5, 3, expect.closeTo(0.15, 10)]);
  });

  it('menolak nilai di luar rentang tabel', () => {
    const table = { xAxis: 'day' as const, start: 0, step: 1, rows: [[1, 2, 0.1], [2, 4, 0.2]] };
    expect(() => cariLms(table, 5)).toThrow(RangeError);
  });

  it('menyesuaikan tinggi badan saat cara ukur tidak sesuai umur', () => {
    expect(sesuaikanTinggi(60, 'berdiri', 200)).toBeCloseTo(60.7, 6); // < 24 bulan diukur berdiri
    expect(sesuaikanTinggi(80, 'telentang', 800)).toBeCloseTo(79.3, 6); // >= 24 bulan diukur telentang
    expect(sesuaikanTinggi(60, 'telentang', 200)).toBe(60);
  });

  it('mengikuti Tabel 2.1 untuk setiap indeks', () => {
    expect(klasifikasiIndeks('bbu', -3.1).tingkat).toBe('konsultasi');
    expect(klasifikasiIndeks('bbu', -2.1).tingkat).toBe('pemantauan');
    expect(klasifikasiIndeks('bbu', -0.5).tingkat).toBe('aman');
    expect(klasifikasiIndeks('bbu', 1.4).tingkat).toBe('aman'); // risiko berat lebih dinilai lewat BB/TB

    expect(klasifikasiIndeks('tbu', -3.1).tingkat).toBe('konsultasi');
    expect(klasifikasiIndeks('tbu', -2.5).tingkat).toBe('pemantauan');
    expect(klasifikasiIndeks('tbu', 0).tingkat).toBe('aman');
    expect(klasifikasiIndeks('tbu', 3.4).tingkat).toBe('pemantauan');

    expect(klasifikasiIndeks('bbtb', -3.1).tingkat).toBe('konsultasi');
    expect(klasifikasiIndeks('bbtb', -2.5).tingkat).toBe('pemantauan');
    expect(klasifikasiIndeks('bbtb', 0).tingkat).toBe('aman');
    expect(klasifikasiIndeks('bbtb', 1.5).tingkat).toBe('pemantauan'); // berisiko gizi lebih
    expect(klasifikasiIndeks('bbtb', 2.5).tingkat).toBe('pemantauan'); // gizi lebih
    expect(klasifikasiIndeks('bbtb', 3.2).tingkat).toBe('konsultasi'); // obesitas
  });

  it('memilih tingkat alert tertinggi bila indeks berbeda', () => {
    expect(tentukanAlert(['aman', 'pemantauan'])).toBe('pemantauan');
    expect(tentukanAlert(['pemantauan', 'konsultasi', 'aman'])).toBe('konsultasi');
    expect(tentukanAlert(['aman', 'aman', 'aman'])).toBe('aman');
  });

  it('Aisyah (P, 8 bulan, 5,9 kg, 60 cm) → Perlu Konsultasi karena TB/U < -3 SD', () => {
    const hasil = hitungZScore(
      {
        jenisKelamin: 'P',
        tanggalLahir: '2026-04-14',
        tanggalUkur: '2026-12-23',
        beratKg: 5.9,
        tinggiCm: 60,
        caraUkur: 'telentang',
      },
      tables,
    );
    expect(hasil.zBbu).toBeCloseTo(-2.59, 1);
    expect(hasil.zTbu).toBeCloseTo(-3.86, 1);
    expect(hasil.zBbtb).toBeCloseTo(0.05, 1);
    expect(hasil.alert).toBe('konsultasi');
    expect(hasil.alertLabel).toBe('Perlu Konsultasi');
    expect(hasil.kategoriTbu).toBe('Sangat pendek');
    expect(hasil.indeks).toHaveLength(3);
    expect(hasil.indeks[1].zTeks).toMatch(/^−3,8[0-9] SD$/);
  });

  it('Bagas (L, 11 bulan, 8,7 kg, 73 cm) → Aman', () => {
    const hasil = hitungZScore(
      {
        jenisKelamin: 'L',
        tanggalLahir: '2026-01-14',
        tanggalUkur: '2026-12-23',
        beratKg: 8.7,
        tinggiCm: 73,
        caraUkur: 'telentang',
      },
      tables,
    );
    expect(hasil.alert).toBe('aman');
    expect(hasil.kategoriBbu).toBe('Berat badan normal');
    expect(hasil.kategoriTbu).toBe('Normal');
    expect(hasil.kategoriBbtb).toBe('Gizi baik');
  });

  it('anak dengan berat sangat rendah mendapat z ekstrapolasi WHO (tidak NaN)', () => {
    const hasil = hitungZScore(
      {
        jenisKelamin: 'P',
        tanggalLahir: '2026-06-14',
        tanggalUkur: '2026-12-23',
        beratKg: 3.5,
        tinggiCm: 55,
        caraUkur: 'telentang',
      },
      tables,
    );
    expect(Number.isFinite(hasil.zBbu)).toBe(true);
    expect(hasil.zBbu).toBeLessThan(-3);
    expect(hasil.alert).toBe('konsultasi');
  });

  it('menolak tanggal ukur sebelum tanggal lahir', () => {
    expect(() =>
      hitungZScore(
        {
          jenisKelamin: 'L',
          tanggalLahir: '2026-12-23',
          tanggalUkur: '2026-12-20',
          beratKg: 5,
          tinggiCm: 60,
          caraUkur: 'telentang',
        },
        tables,
      ),
    ).toThrow(RangeError);
  });
});

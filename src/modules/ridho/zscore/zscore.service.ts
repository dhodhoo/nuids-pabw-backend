import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../core/database/database.service';
import { buatGrafikBbu, buatGrafikLengkap, hitungZScore } from './zscore.calculator';
import type { InputGrafikKunjungan } from './zscore.calculator';
import type {
  GrafikBbu,
  HasilZScore,
  InputHitungZScore,
  JenisKelamin,
  LmsTable,
  LmsTables,
  GrafikLengkap,
} from './zscore.types';

// Versi tabel rujukan yang dipakai untuk perhitungan baru.
// Nilai versi ikut disimpan pada kolom hasil_gizi.id_versi_tabel.
export const VERSI_ZSCORE_AKTIF = process.env.ZSCORE_VERSION ?? 'permenkes-2-2020-v1';

/**
 * Menghitung z-score TB/U, BB/U, BB/TB dan menetapkan Growth Alert.
 * Tabel LMS dibaca dari `tabel_z_score` (berversi) lalu di-cache di memori.
 */
@Injectable()
export class ZscoreService {
  private cache = new Map<string, LmsTables>();

  constructor(private readonly db: DatabaseService) {}

  async muatTabel(versi = VERSI_ZSCORE_AKTIF): Promise<LmsTables> {
    const ada = this.cache.get(versi);
    if (ada) return ada;

    const hasil = await this.db.query<{
      indikator: string;
      jenis_kelamin: JenisKelamin;
      x_axis: string;
      data: { xAxis: string; start: number; step: number; rows: number[][] };
    }>(
      `SELECT indikator, jenis_kelamin, x_axis, data
         FROM tabel_z_score
        WHERE id_versi = $1`,
      [versi],
    );
    if (hasil.rows.length === 0) {
      throw new Error(
        `Tabel rujukan z-score versi "${versi}" belum ada di basis data. Jalankan migrasi Supabase terlebih dahulu.`,
      );
    }

    const tabel: Record<string, LmsTable> = {};
    for (const baris of hasil.rows) {
      tabel[`${baris.indikator}:${baris.jenis_kelamin}:${baris.x_axis}`] = {
        xAxis: baris.data.xAxis as LmsTable['xAxis'],
        start: baris.data.start,
        step: baris.data.step,
        rows: baris.data.rows,
      };
    }
    const tables: LmsTables = { versi, tabel };
    this.cache.set(versi, tables);
    return tables;
  }

  async hitung(input: InputHitungZScore): Promise<HasilZScore> {
    const tables = await this.muatTabel();
    return hitungZScore(input, tables);
  }

  async grafikBbu(
    jenisKelamin: JenisKelamin,
    kunjungan: { tanggalUkur: string; beratKg: number; usiaHari: number }[],
  ): Promise<GrafikBbu> {
    const tables = await this.muatTabel();
    const tabelWfa = tables.tabel[`bbu:${jenisKelamin}:day`];
    if (!tabelWfa) throw new Error('Tabel BB/U belum tersedia.');
    return buatGrafikBbu(jenisKelamin, tabelWfa, tables.versi, kunjungan);
  }

  async grafikLengkap(
    jenisKelamin: JenisKelamin,
    kunjungan: InputGrafikKunjungan[],
  ): Promise<GrafikLengkap> {
    const tables = await this.muatTabel();
    return buatGrafikLengkap(jenisKelamin, tables, kunjungan);
  }
}

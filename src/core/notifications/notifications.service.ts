import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';

type Queryable = Pick<PoolClient, 'query'>;

export type JenisNotifikasi =
  | 'eskalasi_baru'
  | 'kasus_diterima'
  | 'permintaan_data'
  | 'pengingat_kunjungan'
  | 'data_tambahan'
  | 'info'
  | 'consent_request'
  | 'consent_aktif'
  | 'consent_dicabut'
  | 'permintaan_hapus'
  | 'rekomendasi_diajukan'
  | 'rekomendasi_terbit'
  | 'rekomendasi_ditolak'
  | 'ukur_ulang'
  | 'keputusan_rujukan'
  | 'kader_baru'
  | 'tautan_konsulen'
  | 'tautan_konsulen_disetujui'
  | 'tautan_konsulen_ditolak'
  | 'akun_diverifikasi';

export interface BuatNotifikasi {
  idPengguna: string;
  jenis: JenisNotifikasi;
  judul: string;
  isi: string;
  idKasus?: string | null;
  tautan?: string | null;
  kunciDedupe?: string | null;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly db: DatabaseService) {}

  async kirim(entry: BuatNotifikasi, client?: PoolClient): Promise<boolean> {
    const sql = `INSERT INTO notifikasi (id_pengguna, id_kasus, jenis, kanal, judul, isi, tautan, kunci_dedupe)
                 VALUES ($1, $2, $3, 'dalam_aplikasi', $4, $5, $6, $7)
                 ON CONFLICT (kunci_dedupe) DO NOTHING
                 RETURNING id_notifikasi`;
    const params = [
      entry.idPengguna,
      entry.idKasus ?? null,
      entry.jenis,
      entry.judul,
      entry.isi,
      entry.tautan ?? null,
      entry.kunciDedupe ?? null,
    ];
    if (client) {
      const hasil = await client.query(sql, params);
      return hasil.rows.length > 0;
    }
    const hasil = await this.db.query(sql, params);
    return hasil.rows.length > 0;
  }

  /** Semua Konsulen aktif (tautan disetujui Kader + SIP berlaku) pada Posyandu terkait. */
  async idKonsulenPosyandu(idPosyandu: string): Promise<string[]> {
    const hasil = await this.db.query<{ id_pengguna: string }>(
      `SELECT kp.id_konsulen AS id_pengguna
         FROM konsulen_posyandu kp
         JOIN konsulen ks ON ks.id_pengguna = kp.id_konsulen
         JOIN pengguna p ON p.id_pengguna = kp.id_konsulen
        WHERE kp.id_posyandu = $1 AND kp.status = 'aktif' AND p.aktif = true
          AND ks.status = 'aktif'
          AND (ks.masa_berlaku_sip IS NULL OR ks.masa_berlaku_sip >= CURRENT_DATE)`,
      [idPosyandu],
    );
    return hasil.rows.map((row) => row.id_pengguna);
  }

  async daftar(idPengguna: string, hanyaBelumDibaca: boolean) {
    const hasil = await this.db.query<{
      id_notifikasi: string;
      id_kasus: string | null;
      jenis: JenisNotifikasi;
      kanal: string;
      judul: string;
      isi: string;
      tautan: string | null;
      status_baca: boolean;
      dibuat_pada: string;
    }>(
      `SELECT id_notifikasi, id_kasus, jenis, kanal, judul, isi, tautan, status_baca,
              dibuat_pada::text AS dibuat_pada
         FROM notifikasi
        WHERE id_pengguna = $1
          AND ($2 = false OR status_baca = false)
        ORDER BY dibuat_pada DESC
        LIMIT 50`,
      [idPengguna, hanyaBelumDibaca],
    );
    const belumDibaca = await this.db.query<{ jumlah: number }>(
      `SELECT COUNT(*)::int AS jumlah FROM notifikasi WHERE id_pengguna = $1 AND status_baca = false`,
      [idPengguna],
    );
    return {
      belumDibaca: belumDibaca.rows[0]?.jumlah ?? 0,
      data: hasil.rows.map((row) => ({
        id: row.id_notifikasi,
        idKasus: row.id_kasus,
        jenis: row.jenis,
        kanal: row.kanal,
        judul: row.judul,
        isi: row.isi,
        tautan: row.tautan,
        sudahDibaca: row.status_baca,
        dibuatPada: row.dibuat_pada,
      })),
    };
  }

  async tandaiDibaca(idPengguna: string, idNotifikasi: string) {
    await this.db.query(
      `UPDATE notifikasi SET status_baca = true WHERE id_notifikasi = $1 AND id_pengguna = $2`,
      [idNotifikasi, idPengguna],
    );
    return { ok: true };
  }

  async tandaiSemuaDibaca(idPengguna: string) {
    await this.db.query(`UPDATE notifikasi SET status_baca = true WHERE id_pengguna = $1`, [idPengguna]);
    return { ok: true };
  }
}

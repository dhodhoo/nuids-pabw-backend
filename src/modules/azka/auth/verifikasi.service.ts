import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../core/database/database.service';

export interface DataPosyandu {
  id: string;
  nama: string;
  kodeWilayah: string | null;
  alamat: string | null;
  kelurahan: string | null;
  kecamatan: string | null;
  kota: string | null;
  puskesmas: string | null;
  diklaimOleh: string | null;
  diklaimPada: string | null;
  terverifikasi: boolean;
  diverifikasiPada: string | null;
  jumlahKader: number;
}

export interface DataKonsulen {
  id: string;
  nama: string;
  email: string;
  username: string | null;
  nomorSip: string | null;
  nomorStr: string | null;
  masaBerlakuSip: string | null;
  spesialisasi: string | null;
  institusi: string | null;
  status: string;
  idPosyandu: string | null;
  namaPosyandu: string | null;
}

export interface DataTautanKonsulen {
  idKonsulen: string;
  nama: string;
  email: string;
  nomorSip: string | null;
  nomorStr: string | null;
  masaBerlakuSip: string | null;
  spesialisasi: string | null;
  institusi: string | null;
  status: string;
  diajukanPada: string;
  diputuskanPada: string | null;
  diputuskanOleh: string | null;
  alasan: string | null;
}

export interface DataAjakanKader {
  id: string;
  posyanduId: string;
  posyanduNama: string;
  kodeWilayah: string | null;
  email: string;
  kedaluwarsa: string;
  dipakai: boolean;
  dibatalkanPada: string | null;
  dibuatPada: string;
  tautan?: string | null;
}

/**
 * Aturan verifikasi pendaftaran tanpa admin (dipakai bersama oleh AuthService,
 * PosyanduService, dan KonsulenService agar tidak ada dua definisi).
 *
 *  - Posyandu: "klaim pertama + ajakan Kader lain". Kader pertama yang mendaftar
 *    dan mengklaim Posyandu langsung terverifikasi (pemilik klaim). Kader lain yang
 *    ingin bergabung harus menerima ajakan dari Kader pemilik Posyandu tersebut.
 *  - Konsulen: mendaftar mandiri → mengajukan tautan ke Posyandu → Kader Posyandu
 *    menyetujui/menolak.
 */
@Injectable()
export class VerifikasiService {
  constructor(private readonly db: DatabaseService) {}

  /** Normalisasi nomor SIP untuk perbandingan: "SIP 1102" ≡ "sip-1102" ≡ "1102". */
  static normalSip(nilai: string): string {
    return nilai.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^SIP/, '');
  }

  static validNik(nik: string): boolean {
    return /^\d{16}$/.test(nik);
  }

  static validNip(nip: string): boolean {
    return /^\d{18}$/.test(nip);
  }

  static validSip(nomor: string): boolean {
    const bersih = VerifikasiService.normalSip(nomor);
    return /^[A-Z0-9]{4,20}$/.test(bersih);
  }

  async posyanduById(idPosyandu: string): Promise<DataPosyandu | null> {
    const hasil = await this.db.query<{
      id_posyandu: string;
      nama: string;
      kode_wilayah: string | null;
      alamat: string | null;
      kelurahan: string | null;
      kecamatan: string | null;
      kota: string | null;
      puskesmas: string | null;
      diklaim_oleh: string | null;
      diklaim_pada: string | null;
      diverifikasi_pada: string | null;
      jumlah_kader: number;
    }>(
      `SELECT p.id_posyandu, p.nama, p.kode_wilayah, p.alamat, p.kelurahan, p.kecamatan, p.kota,
              p.puskesmas, p.diklaim_oleh::text AS diklaim_oleh, p.diklaim_pada::text AS diklaim_pada,
              p.diverifikasi_pada::text AS diverifikasi_pada,
              (SELECT COUNT(*)::int FROM kader k WHERE k.id_posyandu = p.id_posyandu AND k.status = 'aktif') AS jumlah_kader
         FROM posyandu p
        WHERE p.id_posyandu = $1`,
      [idPosyandu],
    );
    const r = hasil.rows[0];
    if (!r) return null;
    return {
      id: r.id_posyandu,
      nama: r.nama,
      kodeWilayah: r.kode_wilayah,
      alamat: r.alamat,
      kelurahan: r.kelurahan,
      kecamatan: r.kecamatan,
      kota: r.kota,
      puskesmas: r.puskesmas,
      diklaimOleh: r.diklaim_oleh,
      diklaimPada: r.diklaim_pada,
      terverifikasi: Boolean(r.diverifikasi_pada),
      diverifikasiPada: r.diverifikasi_pada,
      jumlahKader: r.jumlah_kader,
    };
  }

  /** Konsulen terverifikasi (SIP masih berlaku) yang berstatus aktif di Posyandu tertentu. */
  async idKonsulenAktifPosyandu(idPosyandu: string): Promise<string[]> {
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

  /** Konsulen terverifikasi yang menangani satu anak (Posyandu anak tersebut). */
  async konsulenAnak(idAnak: string): Promise<{ id: string; nama: string; nomorSip: string | null; idPosyandu: string } | null> {
    const hasil = await this.db.query<{ id_pengguna: string; nama: string; nomor_sip: string | null; id_posyandu: string }>(
      `SELECT ks.id_pengguna, p.nama, ks.nomor_sip, a.id_posyandu
         FROM anak a
         JOIN konsulen_posyandu kp ON kp.id_posyandu = a.id_posyandu AND kp.status = 'aktif'
         JOIN konsulen ks ON ks.id_pengguna = kp.id_konsulen AND ks.status = 'aktif'
         JOIN pengguna p ON p.id_pengguna = ks.id_pengguna AND p.aktif = true
        WHERE a.id_anak = $1
        ORDER BY kp.diputuskan_pada DESC NULLS LAST
        LIMIT 1`,
      [idAnak],
    );
    const r = hasil.rows[0];
    return r
      ? { id: r.id_pengguna, nama: r.nama, nomorSip: r.nomor_sip, idPosyandu: r.id_posyandu }
      : null;
  }

  /** Daftar konsulen untuk keperluan data (mis. nomor SIP di dokumen). */
  async konsulenById(idKonsulen: string): Promise<DataKonsulen | null> {
    const hasil = await this.db.query<{
      id_pengguna: string;
      nama: string;
      email: string;
      username: string | null;
      nomor_sip: string | null;
      nomor_str: string | null;
      masa_berlaku_sip: string | null;
      spesialisasi: string | null;
      institusi: string | null;
      status: string;
      id_posyandu: string | null;
      nama_posyandu: string | null;
    }>(
      `SELECT p.id_pengguna, p.nama, p.email, p.username, ks.nomor_sip, ks.nomor_str,
              ks.masa_berlaku_sip::text AS masa_berlaku_sip, ks.spesialisasi, ks.institusi,
              ks.status, ks.id_posyandu, pos.nama AS nama_posyandu
         FROM konsulen ks
         JOIN pengguna p ON p.id_pengguna = ks.id_pengguna
         LEFT JOIN posyandu pos ON pos.id_posyandu = ks.id_posyandu
        WHERE ks.id_pengguna = $1`,
      [idKonsulen],
    );
    const r = hasil.rows[0];
    if (!r) return null;
    return {
      id: r.id_pengguna,
      nama: r.nama,
      email: r.email,
      username: r.username,
      nomorSip: r.nomor_sip,
      nomorStr: r.nomor_str,
      masaBerlakuSip: r.masa_berlaku_sip,
      spesialisasi: r.spesialisasi,
      institusi: r.institusi,
      status: r.status,
      idPosyandu: r.id_posyandu,
      namaPosyandu: r.nama_posyandu,
    };
  }
}

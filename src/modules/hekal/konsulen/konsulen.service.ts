import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../../core/database/database.service';
import { ChildrenService } from '../../azka/anak/children.service';
import { ZscoreService } from '../../ridho/zscore/zscore.service';
import { STATUS_KASUS_LABEL } from '../../../core/common/status';
import { diffDays, formatZ, inisial, todayString, umurTeks } from '../../../core/common/date.util';
import type { AuthUser } from '../../../core/auth/auth.types';

@Injectable()
export class KonsulenService {
  constructor(
    private readonly db: DatabaseService,
    private readonly children: ChildrenService,
    private readonly zscore: ZscoreService,
  ) {}

  private async posyandu(idPosyandu: string) {
    const hasil = await this.db.query<{ id_posyandu: string; nama: string; alamat: string | null; kota: string | null }>(
      `SELECT id_posyandu, nama, alamat, kota FROM posyandu WHERE id_posyandu = $1`,
      [idPosyandu],
    );
    const r = hasil.rows[0];
    return r ? { id: r.id_posyandu, nama: r.nama, alamat: r.alamat, kota: r.kota } : null;
  }

  /** Daftar anak di Posyandu binaan dengan pencarian, filter alert, dan pagination. */
  async daftarAnak(user: AuthUser, q?: string, alert?: string, page = 1, limit = 5) {
    const hariIni = todayString();
    const idPosyandu = user.idPosyandu as string;
    const semua = await this.children.daftarAnak(idPosyandu, hariIni);
    const kata = (q ?? '').trim().toLowerCase();
    let data = semua;
    if (kata) {
      data = data.filter(
        (a) =>
          a.nama.toLowerCase().includes(kata) ||
          a.nik.includes(kata) ||
          (a.namaIbu ?? '').toLowerCase().includes(kata),
      );
    }
    if (alert) {
      data = data.filter((a) => a.kunjunganTerakhir?.alert === alert);
    }
    const limitAman = Math.max(1, Math.min(50, Math.trunc(limit) || 5));
    const total = data.length;
    const totalPages = Math.max(1, Math.ceil(total / limitAman));
    const pageAman = Math.max(1, Math.min(totalPages, Math.trunc(page) || 1));
    const mulai = (pageAman - 1) * limitAman;
    const items = data.slice(mulai, mulai + limitAman).map((a) => ({
      ...a,
      statusLabel: a.status === 'aktif' ? 'Aktif' : a.status === 'menunggu_consent' ? 'Menunggu Consent' : a.status === 'menunggu_profil' ? 'Menunggu Profil' : 'Ditangguhkan',
    }));
    return {
      posyandu: await this.posyandu(idPosyandu),
      total,
      page: pageAman,
      limit: limitAman,
      totalPages,
      items,
    };
  }

  /** Detail anak (read-only) untuk Konsulen: riwayat, grafik, consent, kasus aktif. */
  async detailAnak(user: AuthUser, idAnak: string) {
    const hariIni = todayString();
    const anak = await this.children.wajibAnak(idAnak, user.idPosyandu, hariIni);
    const riwayat = await this.children.riwayatKunjungan(anak.id);
    const grafik = await this.zscore.grafikBbu(
      anak.jenisKelamin,
      riwayat.map((k) => ({
        tanggalUkur: k.tanggalUkur,
        beratKg: k.beratKg,
        usiaHari: diffDays(anak.tanggalLahir, k.tanggalUkur),
      })),
    );
    const kasus = await this.db.query<{ id_kasus: string; kode: string; status: string }>(
      `SELECT id_kasus, kode, status::text AS status FROM kasus_eskalasi
        WHERE id_anak = $1 AND status NOT IN ('selesai', 'ditolak')
        ORDER BY diajukan_pada DESC LIMIT 1`,
      [anak.id],
    );
    const k = kasus.rows[0];
    return {
      anak,
      riwayat,
      grafik,
      consent: await this.children.consentTerkini(anak.id),
      riwayatConsent: await this.children.riwayatConsent(anak.id),
      eskalasi: k
        ? { id: k.id_kasus, kode: k.kode, status: k.status, statusLabel: STATUS_KASUS_LABEL[k.status] ?? k.status }
        : null,
    };
  }

  /** Laporan Posyandu bulanan + CSV. */
  async laporan(user: AuthUser, bulan?: string) {
    const hariIni = todayString();
    const periode = /^\d{4}-\d{2}$/.test(bulan ?? '') ? (bulan as string) : hariIni.slice(0, 7);
    const idPosyandu = user.idPosyandu as string;
    const [anakSemua, posyandu] = await Promise.all([
      this.children.daftarAnak(idPosyandu, hariIni),
      this.posyandu(idPosyandu),
    ]);
    const anakAktif = anakSemua.filter((a) => a.status === 'aktif');
    const totalAktif = anakAktif.length;

    const kunjunganBulan = await this.db.query<{
      id_anak: string;
      id_kunjungan: string;
      tanggal_ukur: string;
      alert: string;
    }>(
      `SELECT k.id_anak, k.id_kunjungan, k.tanggal_ukur::text AS tanggal_ukur, h.alert::text AS alert
         FROM kunjungan k
         JOIN hasil_gizi h ON h.id_kunjungan = k.id_kunjungan
         JOIN anak a ON a.id_anak = k.id_anak
        WHERE a.id_posyandu = $1
          AND to_char(k.tanggal_ukur, 'YYYY-MM') = $2`,
      [idPosyandu, periode],
    );
    const diukurSet = new Set(kunjunganBulan.rows.filter((r) => anakAktif.some((a) => a.id === r.id_anak)).map((r) => r.id_anak));
    const diukurBulanIni = diukurSet.size;
    const cakupanPersen = totalAktif > 0 ? Math.round((diukurBulanIni / totalAktif) * 100) : 0;

    const sebaran = { aman: 0, pemantauan: 0, konsultasi: 0 };
    for (const a of anakAktif) {
      const alert = a.kunjunganTerakhir?.alert;
      if (alert && a.kunjunganTerakhir && a.kunjunganTerakhir.tanggalUkur.startsWith(periode)) {
        sebaran[alert] += 1;
      }
    }

    const perluTindakLanjut = anakAktif.filter(
      (a) => a.kunjunganTerakhir?.alert === 'konsultasi' || a.kunjunganTerakhir?.alert === 'pemantauan',
    ).length;
    const [belum, eskalasiSelesai, rujukanDsa, rekomendasiTervalidasi, kasusTerbaru, menungguTelaah, pemantauan] = await Promise.all([
      this.db.query<{ jumlah: number }>(
        `SELECT COUNT(*)::int AS jumlah
           FROM anak a
           JOIN LATERAL (
             SELECT k.id_kunjungan FROM kunjungan k
              WHERE k.id_anak = a.id_anak
              ORDER BY k.tanggal_ukur DESC, k.dibuat_pada DESC LIMIT 1
           ) k ON true
           JOIN hasil_gizi h ON h.id_kunjungan = k.id_kunjungan
          WHERE a.id_posyandu = $1 AND a.status = 'aktif' AND h.alert = 'konsultasi'
            AND NOT EXISTS (SELECT 1 FROM kasus_eskalasi ke WHERE ke.id_kunjungan = k.id_kunjungan)`,
        [idPosyandu],
      ),
      this.db.query<{ jumlah: number }>(
        `SELECT COUNT(*)::int AS jumlah
           FROM kasus_eskalasi ke
           JOIN anak a ON a.id_anak = ke.id_anak
          WHERE a.id_posyandu = $1 AND ke.status = 'selesai'
            AND to_char(ke.selesai_pada, 'YYYY-MM') = $2`,
        [idPosyandu, periode],
      ),
      this.db.query<{ jumlah: number }>(
        `SELECT COUNT(*)::int AS jumlah
           FROM keputusan_rujuk kr
           JOIN kasus_eskalasi ke ON ke.id_kasus = kr.id_kasus
           JOIN anak a ON a.id_anak = ke.id_anak
          WHERE a.id_posyandu = $1 AND kr.jenis = 'rujuk_dsa'
            AND ke.status = 'selesai' AND to_char(ke.selesai_pada, 'YYYY-MM') = $2`,
        [idPosyandu, periode],
      ),
      this.db.query<{ jumlah: number }>(
        `SELECT COUNT(*)::int AS jumlah
           FROM rekomendasi r
           JOIN anak a ON a.id_anak = r.id_anak
          WHERE a.id_posyandu = $1 AND r.status = 'terbit'
            AND to_char(r.waktu_validasi, 'YYYY-MM') = $2`,
        [idPosyandu, periode],
      ),
      this.db.query<{
        id_kasus: string;
        kode: string;
        status: string;
        diajukan_pada: string;
        nama: string;
        jenis: string | null;
      }>(
        `SELECT ke.id_kasus, ke.kode, ke.status::text AS status, ke.diajukan_pada::text AS diajukan_pada,
                a.nama, kr.jenis
           FROM kasus_eskalasi ke
           JOIN anak a ON a.id_anak = ke.id_anak
           LEFT JOIN keputusan_rujuk kr ON kr.id_kasus = ke.id_kasus
          WHERE a.id_posyandu = $1
          ORDER BY ke.diajukan_pada DESC
          LIMIT 5`,
        [idPosyandu],
      ),
      this.db.query<{ jumlah: number }>(
        `SELECT COUNT(*)::int AS jumlah
           FROM kasus_eskalasi ke
           JOIN anak a ON a.id_anak = ke.id_anak
          WHERE a.id_posyandu = $1 AND ke.status = 'menunggu_telaah'
            AND ke.diajukan_pada < now() - interval '24 hours'`,
        [idPosyandu],
      ),
      this.db.query<{ jumlah: number }>(
        `SELECT COUNT(DISTINCT a.id_anak)::int AS jumlah
           FROM anak a
           JOIN LATERAL (
             SELECT k.id_kunjungan FROM kunjungan k
              WHERE k.id_anak = a.id_anak
              ORDER BY k.tanggal_ukur DESC, k.dibuat_pada DESC LIMIT 1
           ) k ON true
           JOIN hasil_gizi h ON h.id_kunjungan = k.id_kunjungan
          WHERE a.id_posyandu = $1 AND a.status = 'aktif' AND h.alert = 'pemantauan'`,
        [idPosyandu],
      ),
    ]);

    return {
      periode,
      tanggalDibuat: hariIni,
      posyandu,
      totalAnak: anakSemua.length,
      totalAktif,
      diukurBulanIni,
      cakupanPersen,
      sebaran,
      perluTindakLanjut,
      belumDieskalasi: belum.rows[0]?.jumlah ?? 0,
      menungguConsent: anakSemua.filter((a) => a.status === 'menunggu_consent').length,
      eskalasiSelesai: eskalasiSelesai.rows[0]?.jumlah ?? 0,
      rujukanDsa: rujukanDsa.rows[0]?.jumlah ?? 0,
      rekomendasiTervalidasi: rekomendasiTervalidasi.rows[0]?.jumlah ?? 0,
      pemantauan: pemantauan.rows[0]?.jumlah ?? 0,
      menungguTelaahLebih24Jam: menungguTelaah.rows[0]?.jumlah ?? 0,
      kasusTerbaru: kasusTerbaru.rows.map((r) => ({
        id: r.id_kasus,
        kode: r.kode,
        namaAnak: r.nama,
        status: r.status,
        statusLabel: STATUS_KASUS_LABEL[r.status] ?? r.status,
        jenis: r.jenis,
        jenisLabel: r.jenis === 'rujuk_dsa' ? 'Rujuk DSA' : r.jenis === 'tangani_posyandu' ? 'Tangani Posyandu' : null,
        diajukanPada: r.diajukan_pada,
      })),
    };
  }

  /** Ekspor CSV laporan anak Posyandu. */
  async csv(user: AuthUser, bulan?: string): Promise<{ filename: string; content: string }> {
    const hariIni = todayString();
    const periode = /^\d{4}-\d{2}$/.test(bulan ?? '') ? (bulan as string) : hariIni.slice(0, 7);
    const anakSemua = await this.children.daftarAnak(user.idPosyandu as string, hariIni);
    const esc = (v: string | number | null | undefined) => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = [
      'nama', 'nik', 'tanggal_lahir', 'umur', 'wali', 'status_consent', 'alert',
      'tanggal_ukur', 'berat_kg', 'tinggi_cm', 'z_bbu', 'z_tbu', 'z_bbtb',
    ];
    const baris = [header.join(',')];
    for (const a of anakSemua) {
      const k = a.kunjunganTerakhir;
      baris.push(
        [
          esc(a.nama),
          esc(a.nik),
          esc(a.tanggalLahir),
          esc(a.umur),
          esc(a.namaWali ?? a.namaIbu),
          esc(a.consentStatus ?? a.status),
          esc(k?.alert ?? ''),
          esc(k?.tanggalUkur ?? ''),
          esc(k?.beratKg ?? ''),
          esc(k?.tinggiCm ?? ''),
          esc(k ? formatZ(k.zBbu ?? 0) : ''),
          esc(k ? formatZ(k.zTbu ?? 0) : ''),
          esc(k ? formatZ(k.zBbtb ?? 0) : ''),
        ].join(','),
      );
    }
    return {
      filename: `laporan-posyandu-${periode}.csv`,
      content: '\uFEFF' + baris.join('\r\n'),
    };
  }
}

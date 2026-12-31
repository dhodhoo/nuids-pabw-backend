import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../core/database/database.service';
import { AuditService } from '../../../core/audit/audit.service';
import { ChildrenService } from '../../azka/anak/children.service';
import type { AnakRingkas, RiwayatKunjungan } from '../../azka/anak/children.service';
import { EscalationsService } from '../eskalasi/escalations.service';
import type { KasusAktif } from '../eskalasi/escalations.service';
import { ZscoreService } from '../zscore/zscore.service';
import { STATUS_ANAK_LABEL, STATUS_KASUS_LABEL } from '../../../core/common/status';
import { addDays, diffDays, todayString } from '../../../core/common/date.util';
import type { AuthUser } from '../../../core/auth/auth.types';
import type { GrafikBbu } from '../zscore/zscore.types';

export interface ItemAntrean extends AnakRingkas {
  statusLabel: string;
  eskalasi: KasusAktif | null;
  belumDieskalasi: boolean;
  perluTindakLanjut: boolean;
  masukPemantauan: boolean;
}

export interface RingkasanKader {
  totalAnak: number;
  sudahDiukurHariIni: number;
  belumDiukurHariIni: number;
  cakupanBulanPersen: number;
  perluTindakLanjut: number;
  belumDieskalasi: number;
  daftarPemantauan: number;
  menungguConsent: number;
  belumAktif: number;
  totalKunjungan: number;
  totalEskalasi: number;
  reminderAktif: { tanggalPosyandu: string; jam: string | null; jumlahPenerima: number } | null;
}

@Injectable()
export class KaderService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly children: ChildrenService,
    private readonly escalations: EscalationsService,
    private readonly zscore: ZscoreService,
  ) {}

  /** Data antrean & ringkasan Posyandu untuk Kader (UC-04 & SD-03). */
  async antrean(user: AuthUser, cari?: string, filter?: string) {
    const hariIni = todayString();
    const idPosyandu = user.idPosyandu as string;
    const [anakSemua, kasusSemua, posyandu] = await Promise.all([
      this.children.daftarAnak(idPosyandu, hariIni),
      this.daftarKasusAktif(idPosyandu),
      this.ambilPosyandu(idPosyandu),
    ]);
    const petaKasus = new Map(kasusSemua.map((kasus) => [kasus.idAnak, kasus]));

    const anakAktif = anakSemua.filter((anak) => anak.status === 'aktif');
    const kunjunganIds = anakAktif
      .map((anak) => anak.kunjunganTerakhir?.id)
      .filter((id): id is string => Boolean(id));
    const [kasusPerKunjungan, keputusanTangani] = await Promise.all([
      this.kasusUntukKunjungan(kunjunganIds),
      this.keputusanTanganiUntukKunjungan(kunjunganIds),
    ]);

    const items: ItemAntrean[] = anakAktif.map((anak) => {
      const eskalasi = petaKasus.get(anak.id) ?? null;
      const alert = anak.kunjunganTerakhir?.alert ?? null;
      const idKunjungan = anak.kunjunganTerakhir?.id ?? null;
      const sudahAdaKasus = idKunjungan ? kasusPerKunjungan.has(idKunjungan) : false;
      const ditanganiPosyandu = idKunjungan ? keputusanTangani.has(idKunjungan) : false;
      const belumDieskalasi = alert === 'konsultasi' && !sudahAdaKasus;
      return {
        ...anak,
        statusLabel: STATUS_ANAK_LABEL[anak.status] ?? anak.status,
        eskalasi,
        belumDieskalasi,
        perluTindakLanjut: alert === 'konsultasi' || alert === 'pemantauan',
        masukPemantauan: alert === 'pemantauan' || ditanganiPosyandu,
      };
    });

    const ringkasan = await this.hitungRingkasan(idPosyandu, anakSemua, items, hariIni);

    const kata = (cari ?? '').trim().toLowerCase();
    let tampil = items;
    if (kata) {
      tampil = tampil.filter((item) => item.nama.toLowerCase().includes(kata) || item.namaIbu?.toLowerCase().includes(kata) || item.nik.includes(kata));
    }
    if (filter === 'belum') {
      tampil = tampil.filter((item) => !item.diukurHariIni);
    } else if (filter === 'tindak') {
      tampil = tampil.filter((item) => item.perluTindakLanjut);
    }

    return {
      tanggal: hariIni,
      posyandu,
      ringkasan,
      items: tampil,
    };
  }

  async ringkasan(user: AuthUser) {
    const hariIni = todayString();
    const data = await this.antrean(user);
    const kasus = await this.daftarKasusAktif(user.idPosyandu as string);
    return {
      tanggal: hariIni,
      posyandu: data.posyandu,
      ringkasan: { ...data.ringkasan, totalEskalasi: kasus.length },
    };
  }

  /** Anak yang boleh dibaca user: wali → anak sendiri (consent aktif); Kader/Konsulen → Posyandu-nya. */
  private async anakUntukUser(user: AuthUser, idAnak: string, hariIni: string): Promise<AnakRingkas> {
    if (user.peran === 'orang_tua') {
      return this.children.wajibAnakWaliAktif(idAnak, user.id, hariIni);
    }
    return this.children.wajibAnak(idAnak, user.idPosyandu, hariIni);
  }

  /** Detail anak + riwayat kunjungan + eskalasi aktif (dipakai form & hasil). */
  async detailAnak(user: AuthUser, idAnak: string, catatAudit = true) {
    const hariIni = todayString();
    const anak = await this.anakUntukUser(user, idAnak, hariIni);
    return this.susunDetail(anak, hariIni, user.id, catatAudit, 'lihat_data_anak');
  }

  /** Halaman hasil pertumbuhan: hasil gizi kunjungan terpilih + grafik + eskalasi. */
  async hasilAnak(user: AuthUser, idAnak: string, idKunjungan?: string) {
    const hariIni = todayString();
    const anak = await this.anakUntukUser(user, idAnak, hariIni);
    const detail = await this.susunDetail(anak, hariIni, user.id, false, 'lihat_hasil_pertumbuhan');
    const kunjungan =
      (idKunjungan ? detail.kunjungan.find((item) => item.id === idKunjungan) : undefined) ??
      detail.kunjunganTerakhir;

    const hasil = kunjungan
      ? {
          versiTabel: kunjungan.versiTabel,
          alert: kunjungan.alert,
          alertLabel: kunjungan.alertLabel,
          kalimat: kunjungan.kalimat,
          langkahBerikutnya: kunjungan.langkahBerikutnya,
          zBbu: kunjungan.indeks[0].z,
          zTbu: kunjungan.indeks[1].z,
          zBbtb: kunjungan.indeks[2].z,
          indeks: kunjungan.indeks,
        }
      : null;

    const kunjunganIds = kunjungan ? [kunjungan.id] : [];
    const kasusKunjungan = await this.kasusUntukKunjungan(kunjunganIds);
    const belumDieskalasi = Boolean(
      kunjungan && kunjungan.alert === 'konsultasi' && !kasusKunjungan.has(kunjungan.id),
    );
    return {
      anak: { ...detail.anak, statusLabel: STATUS_ANAK_LABEL[anak.status] ?? anak.status },
      kunjungan,
      hasil,
      eskalasi: detail.eskalasi,
      belumDieskalasi,
      perluAjukanEskalasi: belumDieskalasi,
      riwayat: detail.kunjungan,
      grafik: detail.grafik,
    };
  }

  private async susunDetail(
    anak: AnakRingkas,
    hariIni: string,
    idPengguna: string,
    catatAudit: boolean,
    aksiAudit: string,
  ) {
    const riwayat = await this.children.riwayatKunjungan(anak.id);
    const kunjunganTerakhir = riwayat[riwayat.length - 1] ?? null;
    const eskalasi = await this.escalations.kasusAktifAnak(anak.id);
    const grafik: GrafikBbu = await this.zscore.grafikBbu(
      anak.jenisKelamin,
      riwayat.map((item) => ({
        tanggalUkur: item.tanggalUkur,
        beratKg: item.beratKg,
        usiaHari: diffDays(anak.tanggalLahir, item.tanggalUkur),
      })),
    );

    if (catatAudit) {
      await this.audit.log({
        idPengguna,
        aksi: aksiAudit,
        objek: 'anak',
        idObjek: anak.id,
      });
    }

    return {
      anak,
      kunjungan: riwayat,
      kunjunganTerakhir,
      eskalasi,
      grafik,
      hariIni,
    };
  }

  private async daftarKasusAktif(idPosyandu: string): Promise<(KasusAktif & { idAnak: string })[]> {
    const hasil = await this.db.query<{
      id_kasus: string;
      id_kunjungan: string;
      id_anak: string;
      kode: string;
      status: string;
      diajukan_pada: string;
      diterima_pada: string | null;
    }>(
      `SELECT ke.id_kasus, ke.id_kunjungan, ke.id_anak, ke.kode, ke.status::text AS status,
              ke.diajukan_pada::text AS diajukan_pada, ke.diterima_pada::text AS diterima_pada
         FROM kasus_eskalasi ke
         JOIN anak a ON a.id_anak = ke.id_anak
        WHERE a.id_posyandu = $1
          AND ke.status NOT IN ('selesai', 'ditolak')
        ORDER BY ke.diajukan_pada DESC`,
      [idPosyandu],
    );
    return hasil.rows.map((row) => ({
      id: row.id_kasus,
      idKunjungan: row.id_kunjungan,
      idAnak: row.id_anak,
      kode: row.kode,
      status: row.status,
      statusLabel: STATUS_KASUS_LABEL[row.status] ?? row.status,
      diajukanPada: row.diajukan_pada,
      diterimaPada: row.diterima_pada,
    }));
  }

  private async kasusUntukKunjungan(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const hasil = await this.db.query<{ id_kunjungan: string }>(
      `SELECT DISTINCT id_kunjungan FROM kasus_eskalasi WHERE id_kunjungan = ANY($1::uuid[])`,
      [ids],
    );
    return new Set(hasil.rows.map((r) => r.id_kunjungan));
  }

  private async keputusanTanganiUntukKunjungan(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const hasil = await this.db.query<{ id_kunjungan: string }>(
      `SELECT DISTINCT ke.id_kunjungan
         FROM kasus_eskalasi ke
         JOIN keputusan_rujuk kr ON kr.id_kasus = ke.id_kasus
        WHERE ke.id_kunjungan = ANY($1::uuid[])
          AND kr.jenis = 'tangani_posyandu'`,
      [ids],
    );
    return new Set(hasil.rows.map((r) => r.id_kunjungan));
  }

  private async ambilPosyandu(idPosyandu: string) {
    const hasil = await this.db.query<{ id_posyandu: string; nama: string; alamat: string | null }>(
      `SELECT id_posyandu, nama, alamat FROM posyandu WHERE id_posyandu = $1`,
      [idPosyandu],
    );
    const row = hasil.rows[0];
    return row ? { id: row.id_posyandu, nama: row.nama, alamat: row.alamat } : null;
  }

  private async terimaWaliPosyandu(idPosyandu: string): Promise<number> {
    const hasil = await this.db.query<{ jumlah: number }>(
      `SELECT COUNT(DISTINCT a.id_wali)::int AS jumlah
         FROM anak a
        WHERE a.id_posyandu = $1
          AND a.id_wali IS NOT NULL
          AND (SELECT c.status::text FROM consent c
                WHERE c.id_anak = a.id_anak
                ORDER BY c.dibuat_pada DESC LIMIT 1) = 'aktif'`,
      [idPosyandu],
    );
    return hasil.rows[0]?.jumlah ?? 0;
  }

  private async hitungRingkasan(
    idPosyandu: string,
    anakSemua: AnakRingkas[],
    items: ItemAntrean[],
    hariIni: string,
  ): Promise<RingkasanKader> {
    const bulan = hariIni.slice(0, 7);
    const [cakupan, kunjungan, eskalasi, reminder] = await Promise.all([
      this.db.query<{ jumlah: number }>(
        `SELECT COUNT(DISTINCT k.id_anak)::int AS jumlah
           FROM kunjungan k
           JOIN anak a ON a.id_anak = k.id_anak
          WHERE a.id_posyandu = $1
            AND a.status = 'aktif'
            AND to_char(k.tanggal_ukur, 'YYYY-MM') = $2`,
        [idPosyandu, bulan],
      ),
      this.db.query<{ jumlah: number }>(
        `SELECT COUNT(*)::int AS jumlah
           FROM kunjungan k
           JOIN anak a ON a.id_anak = k.id_anak
          WHERE a.id_posyandu = $1`,
        [idPosyandu],
      ),
      this.db.query<{ jumlah: number }>(
        `SELECT COUNT(*)::int AS jumlah
           FROM kasus_eskalasi ke
           JOIN anak a ON a.id_anak = ke.id_anak
          WHERE a.id_posyandu = $1`,
        [idPosyandu],
      ),
      this.db.query<{ tanggal_posyandu: string; jam: string | null }>(
        `SELECT tanggal_posyandu::text AS tanggal_posyandu, to_char(jam, 'HH24:MI') AS jam
           FROM reminder
          WHERE id_posyandu = $1 AND aktif = true
          ORDER BY diperbarui_pada DESC
          LIMIT 1`,
        [idPosyandu],
      ),
    ]);
    const totalAktif = items.length || 1;
    const sudah = items.filter((item) => item.diukurHariIni).length;
    const rem = reminder.rows[0];
    const reminderAktif = rem
      ? {
          tanggalPosyandu: rem.tanggal_posyandu,
          jam: rem.jam,
          jumlahPenerima: await this.terimaWaliPosyandu(idPosyandu),
        }
      : null;

    return {
      totalAnak: anakSemua.length,
      sudahDiukurHariIni: sudah,
      belumDiukurHariIni: items.length - sudah,
      cakupanBulanPersen: Math.round(((cakupan.rows[0]?.jumlah ?? 0) / totalAktif) * 100),
      perluTindakLanjut: items.filter((item) => item.perluTindakLanjut).length,
      belumDieskalasi: items.filter((item) => item.belumDieskalasi).length,
      daftarPemantauan: items.filter((item) => item.masukPemantauan).length,
      menungguConsent: anakSemua.filter((a) => a.status === 'menunggu_consent').length,
      belumAktif: anakSemua.filter((a) => a.status !== 'aktif').length,
      totalKunjungan: kunjungan.rows[0]?.jumlah ?? 0,
      totalEskalasi: eskalasi.rows[0]?.jumlah ?? 0,
      reminderAktif,
    };
  }
}

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../../core/database/database.service';
import { AuditService } from '../../../core/audit/audit.service';
import { ChildrenService } from '../../azka/anak/children.service';
import type { AnakRingkas, RiwayatKunjungan } from '../../azka/anak/children.service';
import { ZscoreService } from '../zscore/zscore.service';
import type { GrafikBbu } from '../zscore/zscore.types';
import { NotificationsService } from '../../../core/notifications/notifications.service';
import { STATUS_KASUS_AKTIF, STATUS_KASUS_LABEL } from '../../../core/common/status';
import { addDays, diffDays, formatZ, inisial, todayString, umurTeks } from '../../../core/common/date.util';
import { ALERT_LABEL, KALIMAT_ALERT, LANGKAH_ALERT } from '../zscore/zscore.calculator';
import type { AlertLevel, JenisKelamin } from '../zscore/zscore.types';
import type { AuthUser } from '../../../core/auth/auth.types';
import type { AjukanEskalasiDto } from './dto/ajukan-eskalasi.dto';
import type { JawabPermintaanDto } from './dto/catatan-telaah.dto';

export interface KasusAktif {
  id: string;
  idKunjungan: string;
  kode: string;
  status: string;
  statusLabel: string;
  diajukanPada: string;
  diterimaPada: string | null;
}

interface BarisKasus {
  id_kasus: string;
  kode: string;
  status: string;
  catatan_klinis: string;
  diajukan_pada: string;
  diterima_pada: string | null;
  id_anak: string;
  id_kunjungan: string;
  id_kader: string;
  id_konsulen: string | null;
  nama_kader: string | null;
  nama_konsulen: string | null;
  nomor_sip: string | null;
  nik: string;
  nama: string;
  jenis_kelamin: JenisKelamin;
  tanggal_lahir: string;
  nama_ibu: string | null;
  alergi: string | null;
  preferensi: string | null;
  anggaran_harian: number | null;
  status_anak: string;
  id_wali: string | null;
  nama_wali: string | null;
  id_posyandu: string;
  posyandu: string;
}

interface BarisAntrean extends BarisKasus {
  k_tanggal_ukur: string;
  k_berat_kg: number;
  k_tinggi_cm: number;
  h_z_bbu: number;
  h_z_tbu: number;
  h_z_bbtb: number;
  h_alert: AlertLevel;
  h_kategori_bbu: string;
  h_kategori_tbu: string;
  h_kategori_bbtb: string;
  h_status_bbu: string;
  h_status_tbu: string;
  h_status_bbtb: string;
}

const SQL_KASUS = `
  SELECT ke.id_kasus, ke.kode, ke.status::text AS status, ke.catatan_klinis,
         ke.diajukan_pada::text AS diajukan_pada, ke.diterima_pada::text AS diterima_pada,
         ke.id_anak, ke.id_kunjungan, ke.id_kader, ke.id_konsulen,
         kd.nama AS nama_kader, kn.nama AS nama_konsulen, ks.nomor_sip,
         a.nik, a.nama, a.jenis_kelamin, a.tanggal_lahir::text AS tanggal_lahir,
         a.nama_ibu, a.alergi, a.preferensi, a.anggaran_harian, a.status::text AS status_anak,
         a.id_wali, w.nama AS nama_wali, p.id_posyandu, p.nama AS posyandu
    FROM kasus_eskalasi ke
    JOIN anak a ON a.id_anak = ke.id_anak
    JOIN posyandu p ON p.id_posyandu = a.id_posyandu
    LEFT JOIN pengguna kd ON kd.id_pengguna = ke.id_kader
    LEFT JOIN pengguna kn ON kn.id_pengguna = ke.id_konsulen
    LEFT JOIN konsulen ks ON ks.id_pengguna = ke.id_konsulen
    LEFT JOIN pengguna w ON w.id_pengguna = a.id_wali
`;

@Injectable()
export class EscalationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly children: ChildrenService,
    private readonly zscore: ZscoreService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------
  // Kader
  // ------------------------------------------------------------------

  /** Kasus aktif (belum selesai/ditolak) milik seekor anak. */
  async kasusAktifAnak(idAnak: string): Promise<KasusAktif | null> {
    const hasil = await this.db.query<{
      id_kasus: string;
      id_kunjungan: string;
      kode: string;
      status: string;
      diajukan_pada: string;
      diterima_pada: string | null;
    }>(
      `SELECT id_kasus, id_kunjungan, kode, status::text AS status,
              diajukan_pada::text AS diajukan_pada, diterima_pada::text AS diterima_pada
         FROM kasus_eskalasi
        WHERE id_anak = $1 AND status NOT IN ('selesai', 'ditolak')
        ORDER BY diajukan_pada DESC
        LIMIT 1`,
      [idAnak],
    );
    const row = hasil.rows[0];
    if (!row) return null;
    return {
      id: row.id_kasus,
      idKunjungan: row.id_kunjungan,
      kode: row.kode,
      status: row.status,
      statusLabel: STATUS_KASUS_LABEL[row.status] ?? row.status,
      diajukanPada: row.diajukan_pada,
      diterimaPada: row.diterima_pada,
    };
  }

  /** UC-06: Kader mengajukan eskalasi kasus Perlu Konsultasi. */
  async ajukan(user: AuthUser, idAnak: string, dto: AjukanEskalasiDto) {
    const hariIni = todayString();
    const anak = await this.children.wajibAnak(idAnak, user.idPosyandu, hariIni);
    if (anak.status !== 'aktif') {
      throw new BadRequestException('Status anak belum Aktif; eskalasi belum dapat diajukan.');
    }
    const consentAnak = await this.children.consentTerkini(anak.id);
    if (!this.children.punyaLingkup(consentAnak, 'telaah_konsulen')) {
      throw new ConflictException(
        'Wali belum menyetujui lingkup telaah Konsulen untuk anak ini. Minta Wali memperbarui consent di halaman Consent & hak data.',
      );
    }

    const riwayat = await this.children.riwayatKunjungan(anak.id);
    const terakhir = riwayat[riwayat.length - 1];
    if (!terakhir) {
      throw new BadRequestException('Belum ada kunjungan untuk anak ini.');
    }

    const kunjunganTarget = dto.idKunjungan
      ? riwayat.find((item) => item.id === dto.idKunjungan)
      : terakhir;
    if (!kunjunganTarget) {
      throw new BadRequestException('Kunjungan yang akan dieskalasi tidak ditemukan.');
    }
    if (kunjunganTarget.alert !== 'konsultasi') {
      throw new BadRequestException(
        'Eskalasi hanya dapat diajukan untuk kunjungan dengan Growth Alert Perlu Konsultasi.',
      );
    }

    // SD-06 langkah 1: cekDuplikasi() → tampilkan status pengajuan & cegah duplikasi ganda.
    const aktif = await this.kasusAktifAnak(anak.id);
    if (aktif) {
      throw new ConflictException({
        kode: 'DUPLIKAT',
        pesan: `Kasus ini sudah pernah diajukan (${aktif.kode}) dan berstatus ${aktif.statusLabel}.`,
        eskalasi: aktif,
      });
    }

    const idKonsulen = await this.notifications.idKonsulenPosyandu(anak.idPosyandu);
    const tahun = hariIni.slice(0, 4);

    const idKasus = await this.db.transaction(async (client) => {
      await client.query(`SELECT id_anak FROM anak WHERE id_anak = $1 FOR UPDATE`, [anak.id]);
      const cek = await client.query(
        `SELECT id_kasus FROM kasus_eskalasi
          WHERE id_anak = $1 AND status NOT IN ('selesai', 'ditolak')
          LIMIT 1`,
        [anak.id],
      );
      if (cek.rows.length > 0) {
        throw new ConflictException({
          kode: 'DUPLIKAT',
          pesan: 'Kasus ini sudah pernah diajukan dan sedang dalam antrean Konsulen.',
        });
      }

      const nomor = await client.query<{ nomor: number }>(
        `SELECT nextval('kasus_eskalasi_seq') AS nomor`,
      );
      const kode = `ESK-${tahun}-${String(nomor.rows[0].nomor).padStart(4, '0')}`;

      const kasus = await client.query<{ id_kasus: string }>(
        `INSERT INTO kasus_eskalasi (kode, id_anak, id_kunjungan, catatan_klinis, status, id_kader)
         VALUES ($1, $2, $3, $4, 'menunggu_telaah', $5)
         RETURNING id_kasus`,
        [kode, anak.id, kunjunganTarget.id, dto.catatanKlinis.trim(), user.id],
      );
      const idBaru = kasus.rows[0].id_kasus;

      // SD-06 langkah 8: kirim notifikasi eskalasi ke Konsulen Posyandu.
      for (const konsulenId of idKonsulen) {
        await this.notifications.kirim(
          {
            idPengguna: konsulenId,
            idKasus: idBaru,
            jenis: 'eskalasi_baru',
            judul: `Eskalasi baru: ${anak.nama}`,
            isi: `${kode} · ${kunjunganTarget.alertLabel} · diajukan Kader ${user.nama}.`,
            tautan: `/konsulen/tinjauan?kasus=${idBaru}`,
            kunciDedupe: `eskalasi_baru:${idBaru}:${konsulenId}`,
          },
          client,
        );
      }

      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'ajukan_eskalasi',
        objek: 'kasus_eskalasi',
        idObjek: idBaru,
        detail: { idAnak: anak.id, idKunjungan: kunjunganTarget.id, kode },
      });

      return idBaru;
    });

    return this.ambilDetail(idKasus);
  }

  // ------------------------------------------------------------------
  // Konsulen (RBAC per Posyandu binaan)
  // ------------------------------------------------------------------

  /** UC-10: antrean kasus eskalasi di Posyandu binaan, terurut waktu pengajuan. */
  async antreanKonsulen(user: AuthUser) {
    const hariIni = todayString();
    const hasil = await this.db.query<BarisAntrean>(
      `SELECT ke.id_kasus, ke.kode, ke.status::text AS status, ke.catatan_klinis,
              ke.diajukan_pada::text AS diajukan_pada, ke.diterima_pada::text AS diterima_pada,
              ke.id_anak, ke.id_kunjungan, ke.id_kader, ke.id_konsulen,
              kd.nama AS nama_kader, kn.nama AS nama_konsulen, ks.nomor_sip,
              a.nik, a.nama, a.jenis_kelamin, a.tanggal_lahir::text AS tanggal_lahir,
              a.nama_ibu, a.alergi, a.preferensi, a.anggaran_harian, a.status::text AS status_anak,
              a.id_wali, w.nama AS nama_wali, p.id_posyandu, p.nama AS posyandu,
              k.tanggal_ukur::text AS k_tanggal_ukur, k.berat_kg AS k_berat_kg, k.tinggi_cm AS k_tinggi_cm,
              h.z_bbu AS h_z_bbu, h.z_tbu AS h_z_tbu, h.z_bbtb AS h_z_bbtb,
              h.alert AS h_alert, h.kategori_bbu AS h_kategori_bbu, h.kategori_tbu AS h_kategori_tbu,
              h.kategori_bbtb AS h_kategori_bbtb, h.status_bbu AS h_status_bbu,
              h.status_tbu AS h_status_tbu, h.status_bbtb AS h_status_bbtb
         FROM kasus_eskalasi ke
         JOIN anak a ON a.id_anak = ke.id_anak
         JOIN posyandu p ON p.id_posyandu = a.id_posyandu
         JOIN kunjungan k ON k.id_kunjungan = ke.id_kunjungan
         JOIN hasil_gizi h ON h.id_kunjungan = k.id_kunjungan
         LEFT JOIN pengguna kd ON kd.id_pengguna = ke.id_kader
         LEFT JOIN pengguna kn ON kn.id_pengguna = ke.id_konsulen
         LEFT JOIN konsulen ks ON ks.id_pengguna = ke.id_konsulen
         LEFT JOIN pengguna w ON w.id_pengguna = a.id_wali
        WHERE a.id_posyandu = $1
          AND ke.status = ANY($2::status_kasus[])
        ORDER BY ke.diajukan_pada DESC`,
      [user.idPosyandu, STATUS_KASUS_AKTIF],
    );

    const items = hasil.rows.map((row) => ({
      id: row.id_kasus,
      kode: row.kode,
      status: row.status,
      statusLabel: STATUS_KASUS_LABEL[row.status] ?? row.status,
      diajukanPada: row.diajukan_pada,
      diterimaPada: row.diterima_pada,
      catatanKlinis: row.catatan_klinis,
      namaKader: row.nama_kader,
      anak: {
        id: row.id_anak,
        nik: row.nik,
        nama: row.nama,
        inisial: inisial(row.nama),
        jenisKelamin: row.jenis_kelamin,
        tanggalLahir: row.tanggal_lahir,
        umur: umurTeks(row.tanggal_lahir, hariIni),
        namaIbu: row.nama_ibu,
        posyandu: row.posyandu,
      },
      kunjungan: {
        id: row.id_kunjungan,
        tanggalUkur: row.k_tanggal_ukur,
        beratKg: row.k_berat_kg,
        tinggiCm: row.k_tinggi_cm,
        alert: row.h_alert,
        alertLabel: ALERT_LABEL[row.h_alert],
        zBbu: row.h_z_bbu,
        zTbu: row.h_z_tbu,
        zBbtb: row.h_z_bbtb,
        zBbuTeks: formatZ(row.h_z_bbu),
        zTbuTeks: formatZ(row.h_z_tbu),
        zBbtbTeks: formatZ(row.h_z_bbtb),
        kategoriBbu: row.h_kategori_bbu,
        kategoriTbu: row.h_kategori_tbu,
        kategoriBbtb: row.h_kategori_bbtb,
      },
    }));

    const ringkasan = {
      total: items.length,
      menungguTelaah: items.filter((item) => item.status === 'menunggu_telaah').length,
      dalamTelaah: items.filter((item) => item.status === 'dalam_telaah').length,
      siapDiputuskan: items.filter((item) => item.status === 'siap_diputuskan').length,
      menungguData: items.filter((item) => item.status === 'menunggu_data').length,
      menungguUkurUlang: items.filter((item) => item.status === 'menunggu_ukur_ulang').length,
    };

    await this.audit.log({
      idPengguna: user.id,
      aksi: 'lihat_tinjauan',
      objek: 'kasus_eskalasi',
      detail: { jumlah: items.length },
    });

    return { tanggal: hariIni, ringkasan, items };
  }

  /** Detail kasus untuk Konsulen (tinjauan) atau Kader (halaman status). */
  async detailKasus(user: AuthUser, idKasus: string, catatAudit = true) {
    const detail = await this.ambilDetail(idKasus);
    const idPosyanduKasus = detail.posyanduId;
    if (user.peran === 'orang_tua') {
      const consent = await this.children.consentTerkini(detail.anak.id);
      if (
        detail.anak.idWali !== user.id ||
        detail.anak.consentStatus !== 'aktif' ||
        !this.children.punyaLingkup(consent, 'telaah_konsulen')
      ) {
        throw new NotFoundException('Kasus eskalasi tidak ditemukan.');
      }
    } else if (idPosyanduKasus !== user.idPosyandu) {
      throw new NotFoundException('Kasus eskalasi tidak ditemukan di Posyandu Anda.');
    }

    if (catatAudit) {
      await this.audit.log({
        idPengguna: user.id,
        aksi: 'lihat_kasus_eskalasi',
        objek: 'kasus_eskalasi',
        idObjek: idKasus,
      });
    }
    return detail;
  }

  /** UC-10: Konsulen menerima kasus → status Dalam Telaah + notifikasi Kader. */
  async terimaKasus(user: AuthUser, idKasus: string) {
    const hasil = await this.db.transaction(async (client) => {
      const kasus = await client.query<{
        id_kasus: string;
        kode: string;
        status: string;
        id_anak: string;
        id_kader: string;
        id_konsulen: string | null;
        id_posyandu: string;
        nama_anak: string;
      }>(
        `SELECT ke.id_kasus, ke.kode, ke.status::text AS status, ke.id_anak, ke.id_kader,
                ke.id_konsulen, a.id_posyandu, a.nama AS nama_anak
           FROM kasus_eskalasi ke
           JOIN anak a ON a.id_anak = ke.id_anak
          WHERE ke.id_kasus = $1
          FOR UPDATE OF ke`,
        [idKasus],
      );
      const row = kasus.rows[0];
      if (!row || row.id_posyandu !== user.idPosyandu) {
        throw new NotFoundException('Kasus eskalasi tidak ditemukan di Posyandu binaan Anda.');
      }

      if (row.status === 'dalam_telaah' && row.id_konsulen === user.id) {
        return { kode: row.kode, status: row.status, sudahDiterima: true };
      }
      if (row.status !== 'menunggu_telaah') {
        throw new ConflictException({
          kode: 'STATUS_TIDAK_VALID',
          pesan: `Kasus tidak dapat diterima karena status saat ini ${STATUS_KASUS_LABEL[row.status] ?? row.status}.`,
        });
      }

      const update = await client.query<{ id_kasus: string; kode: string; status: string; diterima_pada: string }>(
        `UPDATE kasus_eskalasi
            SET status = 'dalam_telaah', id_konsulen = $2, diterima_pada = now()
          WHERE id_kasus = $1 AND status = 'menunggu_telaah'
          RETURNING id_kasus, kode, status::text AS status, diterima_pada::text AS diterima_pada`,
        [idKasus, user.id],
      );
      if (update.rows.length === 0) {
        throw new ConflictException('Kasus sudah diubah oleh pengguna lain. Muat ulang antrean.');
      }
      const updated = update.rows[0];

      // SD-06 langkah 15–16: kirim notifikasi kasus diterima ke Kader pengaju.
      await this.notifications.kirim(
        {
          idPengguna: row.id_kader,
          idKasus: row.id_kasus,
          jenis: 'kasus_diterima',
          judul: `Kasus ${row.kode} diterima Konsulen`,
          isi: `${user.nama} mulai menelaah kasus ${row.nama_anak} (${row.kode}).`,
          tautan: `/kader/eskalasi/status/${row.id_kasus}`,
          kunciDedupe: `kasus_diterima:${row.kode}`,
        },
        client,
      );

      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'terima_kasus',
        objek: 'kasus_eskalasi',
        idObjek: row.id_kasus,
        detail: { kode: row.kode, idAnak: row.id_anak },
      });

      return { ...updated, sudahDiterima: false };
    });

    return {
      id: idKasus,
      kode: hasil.kode,
      status: 'dalam_telaah',
      statusLabel: STATUS_KASUS_LABEL.dalam_telaah,
      sudahDiterima: hasil.sudahDiterima,
    };
  }

  /** UC-06 A2: pengingat ke Kader untuk kasus Perlu Konsultasi yang belum dieskalasi > 3 hari. */
  async buatPengingatEskalasiTertunda() {
    const batas = addDays(todayString(), -3);
    const hasil = await this.db.query<{
      id_kunjungan: string;
      id_anak: string;
      id_kader: string;
      tanggal_ukur: string;
      nama: string;
    }>(
      `SELECT k.id_kunjungan, k.id_anak, k.id_kader, k.tanggal_ukur::text AS tanggal_ukur, a.nama
         FROM kunjungan k
         JOIN hasil_gizi h ON h.id_kunjungan = k.id_kunjungan
         JOIN anak a ON a.id_anak = k.id_anak
        WHERE h.alert = 'konsultasi'
          AND k.id_kader IS NOT NULL
          AND k.tanggal_ukur <= $1
          AND k.id_kunjungan = (
                SELECT k2.id_kunjungan FROM kunjungan k2
                 WHERE k2.id_anak = k.id_anak
                 ORDER BY k2.tanggal_ukur DESC, k2.dibuat_pada DESC
                 LIMIT 1)
          AND NOT EXISTS (
                SELECT 1 FROM kasus_eskalasi ke
                 WHERE ke.id_anak = k.id_anak
                   AND ke.id_kunjungan = k.id_kunjungan)`,
      [batas],
    );

    let dibuat = 0;
    for (const row of hasil.rows) {
      const terkirim = await this.notifications.kirim({
        idPengguna: row.id_kader,
        jenis: 'pengingat_kunjungan',
        judul: `Pengingat: ${row.nama} belum dieskalasi`,
        isi: `Hasil ukur ${row.tanggal_ukur} berstatus Perlu Konsultasi dan belum dieskalasi lebih dari 3 hari.`,
        tautan: `/kader/eskalasi/${row.id_anak}`,
        kunciDedupe: `pengingat_eskalasi:${row.id_kunjungan}`,
      });
      if (terkirim) dibuat += 1;
    }
    return { diperiksa: hasil.rows.length, notifikasiDibuat: dibuat };
  }

  // ------------------------------------------------------------------
  // UC-11 (ditangani juga SD-07): telaah kasus oleh Konsulen
  // ------------------------------------------------------------------

  /** UC-11 A1: Kader melengkapi data → status kembali Dalam Telaah + notifikasi Konsulen. */
  async jawabPermintaanData(user: AuthUser, idKasus: string, dto: JawabPermintaanDto) {
    return this.db.transaction(async (client) => {
      const kasus = await client.query<{
        id_kasus: string;
        kode: string;
        status: string;
        id_posyandu: string;
        id_konsulen: string | null;
        nama_anak: string;
      }>(
        `SELECT ke.id_kasus, ke.kode, ke.status::text AS status, a.id_posyandu,
                ke.id_konsulen, a.nama AS nama_anak
           FROM kasus_eskalasi ke
           JOIN anak a ON a.id_anak = ke.id_anak
          WHERE ke.id_kasus = $1
          FOR UPDATE OF ke`,
        [idKasus],
      );
      const row = kasus.rows[0];
      if (!row || row.id_posyandu !== user.idPosyandu) {
        throw new NotFoundException('Kasus eskalasi tidak ditemukan di Posyandu Anda.');
      }
      if (row.status !== 'menunggu_data') {
        throw new ConflictException({
          kode: 'STATUS_TIDAK_VALID',
          pesan: `Kasus tidak sedang menunggu data (status saat ini: ${STATUS_KASUS_LABEL[row.status] ?? row.status}).`,
        });
      }
      const permintaan = await client.query<{ id_permintaan: string }>(
        `SELECT id_permintaan FROM permintaan_data
          WHERE id_kasus = $1 AND status = 'menunggu'
          ORDER BY dibuat_pada DESC
          LIMIT 1
          FOR UPDATE`,
        [idKasus],
      );
      const idPermintaan = permintaan.rows[0]?.id_permintaan;
      if (!idPermintaan) {
        throw new ConflictException('Tidak ada permintaan data yang sedang menunggu jawaban.');
      }
      await client.query(
        `UPDATE permintaan_data
            SET status = 'dijawab', jawaban_kader = $2, dijawab_oleh = $3, waktu_dijawab = now()
          WHERE id_permintaan = $1`,
        [idPermintaan, dto.jawaban.trim(), user.id],
      );
      await client.query(
        `UPDATE kasus_eskalasi SET status = 'dalam_telaah' WHERE id_kasus = $1`,
        [idKasus],
      );

      const idKonsulen = row.id_konsulen
        ? [row.id_konsulen]
        : await this.notifications.idKonsulenPosyandu(row.id_posyandu);
      for (const konsulenId of idKonsulen) {
        await this.notifications.kirim(
          {
            idPengguna: konsulenId,
            idKasus,
            jenis: 'data_tambahan',
            judul: `Data tambahan untuk ${row.kode}`,
            isi: `Kader ${user.nama} mengirim data tambahan untuk ${row.nama_anak}: ${dto.jawaban.trim()}`,
            tautan: `/konsulen/tinjauan?kasus=${idKasus}`,
            kunciDedupe: `data_tambahan:${idPermintaan}:${konsulenId}`,
          },
          client,
        );
      }
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'jawab_permintaan_data',
        objek: 'kasus_eskalasi',
        idObjek: idKasus,
        detail: { kode: row.kode, idPermintaan },
      });
      return {
        id: idKasus,
        status: 'dalam_telaah',
        statusLabel: STATUS_KASUS_LABEL.dalam_telaah,
      };
    });
  }

  private async kunciKasusUntukKonsulen(client: PoolClient, idKasus: string, user: AuthUser) {
    const kasus = await client.query<{
      id_kasus: string;
      kode: string;
      status: string;
      id_anak: string;
      id_kader: string;
      id_posyandu: string;
      nama_anak: string;
    }>(
      `SELECT ke.id_kasus, ke.kode, ke.status::text AS status, ke.id_anak, ke.id_kader,
              a.id_posyandu, a.nama AS nama_anak
         FROM kasus_eskalasi ke
         JOIN anak a ON a.id_anak = ke.id_anak
        WHERE ke.id_kasus = $1
        FOR UPDATE OF ke`,
      [idKasus],
    );
    const row = kasus.rows[0];
    if (!row || row.id_posyandu !== user.idPosyandu) {
      throw new NotFoundException('Kasus eskalasi tidak ditemukan di Posyandu binaan Anda.');
    }
    return row;
  }

  // ------------------------------------------------------------------
  // Internal helpers
  // ------------------------------------------------------------------

  private async ambilDetail(idKasus: string): Promise<DetailKasus> {
    const hariIni = todayString();
    const hasil = await this.db.query<BarisKasus>(`${SQL_KASUS} WHERE ke.id_kasus = $1`, [idKasus]);
    const row = hasil.rows[0];
    if (!row) throw new NotFoundException('Kasus eskalasi tidak ditemukan.');

    const anak = await this.children.wajibAnak(row.id_anak, row.id_posyandu, hariIni);
    const riwayat = await this.children.riwayatKunjungan(row.id_anak);
    const kunjungan = riwayat.find((item) => item.id === row.id_kunjungan) ?? riwayat[riwayat.length - 1] ?? null;

    const grafik = await this.zscore.grafikBbu(
      anak.jenisKelamin,
      riwayat.map((item) => ({
        tanggalUkur: item.tanggalUkur,
        beratKg: item.beratKg,
        usiaHari: diffDays(anak.tanggalLahir, item.tanggalUkur),
      })),
    );

    const rekomendasi = await this.db.query<{
      id_rekomendasi: string;
      isi: string;
      status: string;
      pesan_kader: string | null;
      dibuat_pada: string;
    }>(
      `SELECT id_rekomendasi, isi, status, pesan_kader, dibuat_pada::text AS dibuat_pada
         FROM rekomendasi
        WHERE id_anak = $1
        ORDER BY dibuat_pada DESC`,
      [row.id_anak],
    );

    const catatanTelaah = await this.db.query<{
      id_catatan: string;
      isi: string;
      waktu: string;
      nama_konsulen: string | null;
    }>(
      `SELECT c.id_catatan, c.isi, c.waktu::text AS waktu, p.nama AS nama_konsulen
         FROM catatan_telaah c
         LEFT JOIN pengguna p ON p.id_pengguna = c.id_konsulen
        WHERE c.id_kasus = $1
        ORDER BY c.waktu ASC`,
      [idKasus],
    );
    const permintaanData = await this.db.query<{
      id_permintaan: string;
      isi: string;
      status: string;
      jawaban_kader: string | null;
      waktu_dijawab: string | null;
      dibuat_pada: string;
      nama_konsulen: string | null;
      nama_kader: string | null;
    }>(
      `SELECT pd.id_permintaan, pd.isi, pd.status, pd.jawaban_kader,
              pd.waktu_dijawab::text AS waktu_dijawab, pd.dibuat_pada::text AS dibuat_pada,
              pk.nama AS nama_konsulen, pw.nama AS nama_kader
         FROM permintaan_data pd
         LEFT JOIN pengguna pk ON pk.id_pengguna = pd.id_konsulen
         LEFT JOIN pengguna pw ON pw.id_pengguna = pd.dijawab_oleh
        WHERE pd.id_kasus = $1
        ORDER BY pd.dibuat_pada ASC`,
      [idKasus],
    );

    const verifikasiUkur = await this.db.query<{
      id_verifikasi: string;
      status: string;
      catatan: string | null;
      waktu: string;
      nama_konsulen: string | null;
    }>(
      `SELECT v.id_verifikasi, v.status, v.catatan, v.waktu::text AS waktu, p.nama AS nama_konsulen
         FROM verifikasi_ukur v
         LEFT JOIN pengguna p ON p.id_pengguna = v.id_konsulen
        WHERE v.id_kasus = $1
        ORDER BY v.waktu DESC`,
      [idKasus],
    );

    const keputusanRows = await this.db.query<{
      id_keputusan: string;
      jenis: string;
      alasan: string;
      instruksi: string | null;
      waktu: string;
      id_konsulen: string;
      nama_konsulen: string | null;
      nomor_sip: string | null;
      id_dokumen: string | null;
      nomor_dokumen: string | null;
      tanggal_dokumen: string | null;
      tujuan: string | null;
    }>(
      `SELECT kr.id_keputusan, kr.jenis, kr.alasan, kr.instruksi, kr.waktu::text AS waktu,
              kr.id_konsulen, p.nama AS nama_konsulen, ks.nomor_sip,
              d.id_dokumen, d.nomor AS nomor_dokumen, d.tanggal::text AS tanggal_dokumen, d.tujuan
         FROM keputusan_rujuk kr
         LEFT JOIN pengguna p ON p.id_pengguna = kr.id_konsulen
         LEFT JOIN konsulen ks ON ks.id_pengguna = kr.id_konsulen
         LEFT JOIN dokumen_rujukan d ON d.id_keputusan = kr.id_keputusan
        WHERE kr.id_kasus = $1
        ORDER BY kr.waktu DESC
        LIMIT 1`,
      [idKasus],
    );
    const kepRow = keputusanRows.rows[0];
    const keputusan = kepRow
      ? {
          id: kepRow.id_keputusan,
          jenis: kepRow.jenis,
          jenisLabel: kepRow.jenis === 'rujuk_dsa' ? 'Rujuk ke DSA' : 'Tangani di Posyandu',
          alasan: kepRow.alasan,
          instruksi: kepRow.instruksi,
          waktu: kepRow.waktu,
          konsulen: {
            id: kepRow.id_konsulen,
            nama: kepRow.nama_konsulen,
            nomorSip: kepRow.nomor_sip,
          },
          dokumen: kepRow.id_dokumen
            ? {
                id: kepRow.id_dokumen,
                nomor: kepRow.nomor_dokumen as string,
                tanggal: kepRow.tanggal_dokumen as string,
                tujuan: kepRow.tujuan as string,
              }
            : null,
        }
      : null;

    const selesai = await this.db.query<{ selesai_pada: string | null }>(
      `SELECT selesai_pada::text AS selesai_pada FROM kasus_eskalasi WHERE id_kasus = $1`,
      [idKasus],
    );

    const hasilGizi = kunjungan
      ? {
          versiTabel: kunjungan.versiTabel,
          alert: kunjungan.alert,
          alertLabel: kunjungan.alertLabel,
          kalimat: KALIMAT_ALERT[kunjungan.alert],
          langkahBerikutnya: LANGKAH_ALERT[kunjungan.alert],
          zBbu: kunjungan.indeks[0].z,
          zTbu: kunjungan.indeks[1].z,
          zBbtb: kunjungan.indeks[2].z,
          indeks: kunjungan.indeks,
        }
      : null;

    return {
      posyanduId: row.id_posyandu,
      kasus: {
        id: row.id_kasus,
        kode: row.kode,
        status: row.status,
        statusLabel: STATUS_KASUS_LABEL[row.status] ?? row.status,
        catatanKlinis: row.catatan_klinis,
        diajukanPada: row.diajukan_pada,
        diterimaPada: row.diterima_pada,
        selesaiPada: selesai.rows[0]?.selesai_pada ?? null,
        idKunjungan: row.id_kunjungan,
        kader: { id: row.id_kader, nama: row.nama_kader },
        konsulen: row.id_konsulen
          ? { id: row.id_konsulen, nama: row.nama_konsulen, nomorSip: row.nomor_sip }
          : null,
      },
      anak: { ...anak, namaWali: row.nama_wali },
      kunjungan,
      hasil: hasilGizi,
      riwayat,
      grafik,
      rekomendasi: rekomendasi.rows.map((r) => ({
        id: r.id_rekomendasi,
        isi: r.isi,
        status: r.status,
        pesanKader: r.pesan_kader,
        dibuatPada: r.dibuat_pada,
      })),
      catatanTelaah: catatanTelaah.rows.map((c) => ({
        id: c.id_catatan,
        isi: c.isi,
        waktu: c.waktu,
        konsulen: c.nama_konsulen,
      })),
      verifikasiUkur: verifikasiUkur.rows.map((v) => ({
        id: v.id_verifikasi,
        status: v.status,
        statusLabel: v.status === 'valid' ? 'Valid' : 'Perlu Ukur Ulang',
        catatan: v.catatan,
        waktu: v.waktu,
        konsulen: v.nama_konsulen,
      })),
      keputusan,
      permintaanData: permintaanData.rows.map((p) => ({
        id: p.id_permintaan,
        isi: p.isi,
        status: p.status,
        jawabanKader: p.jawaban_kader,
        waktuDijawab: p.waktu_dijawab,
        dibuatPada: p.dibuat_pada,
        konsulen: p.nama_konsulen,
        kader: p.nama_kader,
      })),
    };
  }
}

export interface HasilGiziKasus {
  versiTabel: string;
  alert: AlertLevel;
  alertLabel: string;
  kalimat: string;
  langkahBerikutnya: string;
  zBbu: number;
  zTbu: number;
  zBbtb: number;
  indeks: RiwayatKunjungan['indeks'];
}

export interface DetailKasus {
  posyanduId: string;
  kasus: {
    id: string;
    kode: string;
    status: string;
    statusLabel: string;
    catatanKlinis: string;
    diajukanPada: string;
    diterimaPada: string | null;
    selesaiPada: string | null;
    idKunjungan: string;
    kader: { id: string; nama: string | null };
    konsulen: { id: string; nama: string | null; nomorSip: string | null } | null;
  };
  anak: AnakRingkas & { namaWali: string | null };
  kunjungan: RiwayatKunjungan | null;
  hasil: HasilGiziKasus | null;
  riwayat: RiwayatKunjungan[];
  grafik: GrafikBbu;
  rekomendasi: {
    id: string;
    isi: string;
    status: string;
    pesanKader: string | null;
    dibuatPada: string;
  }[];
  verifikasiUkur: {
    id: string;
    status: string;
    statusLabel: string;
    catatan: string | null;
    waktu: string;
    konsulen: string | null;
  }[];
  keputusan: {
    id: string;
    jenis: string;
    jenisLabel: string;
    alasan: string;
    instruksi: string | null;
    waktu: string;
    konsulen: { id: string; nama: string | null; nomorSip: string | null };
    dokumen: { id: string; nomor: string; tanggal: string; tujuan: string } | null;
  } | null;
  catatanTelaah: { id: string; isi: string; waktu: string; konsulen: string | null }[];
  permintaanData: {
    id: string;
    isi: string;
    status: string;
    jawabanKader: string | null;
    waktuDijawab: string | null;
    dibuatPada: string;
    konsulen: string | null;
    kader: string | null;
  }[];
}

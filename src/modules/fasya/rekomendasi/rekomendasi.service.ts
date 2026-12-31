import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../../core/database/database.service';
import { AuditService } from '../../../core/audit/audit.service';
import { NotificationsService } from '../../../core/notifications/notifications.service';
import { ChildrenService } from '../../azka/anak/children.service';
import { todayString, umurTeks } from '../../../core/common/date.util';
import type { AuthUser } from '../../../core/auth/auth.types';
import { DeepseekService } from './deepseek.service';
import type { BahanKatalog, KonteksRekomendasi, MenuDraft } from './deepseek.service';
import type { GenerateRekomendasiDto, UbahRekomendasiDto } from './dto/rekomendasi.dto';

const STATUS_LABEL: Record<string, string> = {
  draf: 'Draf',
  menunggu_validasi: 'Menunggu Validasi',
  terbit: 'Terpublikasi',
  ditolak: 'Ditolak',
};

const SANGKALAN = 'Rekomendasi ini bersifat informatif dan bukan diagnosis. Konsulen tetap memverifikasi.';

interface BarisRekomendasi {
  id_rekomendasi: string;
  id_anak: string;
  id_kunjungan: string | null;
  isi: string;
  sangkalan: string | null;
  status: string;
  id_pembuat: string | null;
  id_validator: string | null;
  waktu_validasi: string | null;
  pesan_kader: string | null;
  alasan_penolakan: string | null;
  catatan_keterbatasan: string | null;
  sumber: string;
  dibuat_pada: string;
  diperbarui_pada: string;
  nama_anak: string;
  jenis_kelamin: 'L' | 'P';
  tanggal_lahir: string;
  alergi: string | null;
  preferensi: string | null;
  anggaran_harian: number | null;
  id_posyandu: string;
  nama_posyandu: string;
  nik: string;
  nama_ibu: string | null;
  id_wali: string | null;
  nama_wali: string | null;
  status_anak: string;
  nama_validator: string | null;
}

const SQL_REKOMENDASI = `
  SELECT r.id_rekomendasi, r.id_anak, r.id_kunjungan, r.isi, r.sangkalan, r.status,
         r.id_pembuat, r.id_validator, r.waktu_validasi::text AS waktu_validasi,
         r.pesan_kader, r.alasan_penolakan, r.catatan_keterbatasan, r.sumber,
         r.dibuat_pada::text AS dibuat_pada, r.diperbarui_pada::text AS diperbarui_pada,
         a.nama AS nama_anak, a.jenis_kelamin, a.tanggal_lahir::text AS tanggal_lahir,
         a.alergi, a.preferensi, a.anggaran_harian, a.id_posyandu, p.nama AS nama_posyandu,
         a.nik, a.nama_ibu, a.id_wali, w.nama AS nama_wali, a.status::text AS status_anak,
         v.nama AS nama_validator
    FROM rekomendasi r
    JOIN anak a ON a.id_anak = r.id_anak
    JOIN posyandu p ON p.id_posyandu = a.id_posyandu
    LEFT JOIN pengguna w ON w.id_pengguna = a.id_wali
    LEFT JOIN pengguna v ON v.id_pengguna = r.id_validator
`;

function normalisasiAlergen(alergi: string | null): string[] {
  if (!alergi) return [];
  const teks = alergi.toLowerCase();
  if (teks.includes('tidak ada') || teks.includes('tidak ada alergi')) return [];
  return teks
    .split(/[,;/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
}

@Injectable()
export class RekomendasiService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly children: ChildrenService,
    private readonly notifications: NotificationsService,
    private readonly ai: DeepseekService,
  ) {}

  /** Ambil posyandu + anak + riwayat + hasil terakhir untuk konteks rekomendasi. */
  private async siapkanKonteks(user: AuthUser, idAnak: string) {
    const hariIni = todayString();
    const anak = await this.children.wajibAnak(idAnak, user.idPosyandu, hariIni);
    if (anak.status !== 'aktif') {
      throw new BadRequestException(
        'Status anak belum Aktif. Lengkapi consent dan profil anak (alergi, preferensi, anggaran) terlebih dahulu.',
      );
    }
    const consentAnak = await this.children.consentTerkini(anak.id);
    if (!this.children.punyaLingkup(consentAnak, 'rekomendasi_gizi')) {
      throw new BadRequestException(
        'Wali belum menyetujui lingkup rekomendasi gizi untuk anak ini. Minta Wali memperbarui pilihan consent di halaman Consent & hak data.',
      );
    }
    if (!anak.alergi || !anak.preferensi || anak.anggaranHarian === null || anak.anggaranHarian <= 0) {
      throw new BadRequestException(
        'Profil anak belum lengkap. Lengkapi alergi, preferensi, dan anggaran harian sebelum menyusun rekomendasi.',
      );
    }
    const riwayat = await this.children.riwayatKunjungan(anak.id);
    const kunjungan = riwayat[riwayat.length - 1] ?? null;
    if (!kunjungan) {
      throw new BadRequestException('Belum ada hasil kunjungan. Catat pengukuran terlebih dahulu.');
    }
    const alergen = normalisasiAlergen(anak.alergi);
    const katalogRows = await this.db.query<{
      id_bahan: string;
      nama: string;
      harga: number;
      alergen: string[];
      kategori: string | null;
    }>(
      `SELECT id_bahan, nama, harga, alergen, kategori
         FROM bahan_makanan
        ORDER BY harga ASC`,
    );
    const katalog: BahanKatalog[] = katalogRows.rows
      .filter((b) => {
        const nama = b.nama.toLowerCase();
        const alergiBahan = (b.alergen ?? []).map((a) => a.toLowerCase());
        if (alergen.some((a) => alergiBahan.includes(a) || nama.includes(a))) return false;
        return true;
      })
      .map((b) => ({
        id: b.id_bahan,
        nama: b.nama,
        harga: b.harga,
        alergen: b.alergen ?? [],
        kategori: b.kategori,
      }));
    const konteks: KonteksRekomendasi = {
      namaAnak: anak.nama,
      umur: anak.umur,
      jenisKelamin: anak.jenisKelamin,
      alert: kunjungan.alert,
      alertLabel: kunjungan.alertLabel,
      kalimat: kunjungan.kalimat,
      zBbu: kunjungan.indeks[0].z,
      zTbu: kunjungan.indeks[1].z,
      zBbtb: kunjungan.indeks[2].z,
      alergi: anak.alergi,
      preferensi: anak.preferensi,
      anggaranHarian: anak.anggaranHarian,
      katalog,
    };
    return { anak, kunjungan, konteks, katalog };
  }

  /** UC-05: Kader menyusun draf rekomendasi + menu (AI/lokal). */
  async generate(user: AuthUser, idAnak: string, dto: GenerateRekomendasiDto) {
    const { anak, kunjungan, konteks, katalog } = await this.siapkanKonteks(user, idAnak);
    if (katalog.length === 0) {
      throw new BadRequestException('Tidak ada bahan makanan yang aman untuk alergi anak ini.');
    }

    if (dto.idRekomendasi) {
      const cek = await this.db.query<{ status: string; id_anak: string }>(
        `SELECT status, id_anak FROM rekomendasi WHERE id_rekomendasi = $1`,
        [dto.idRekomendasi],
      );
      const row = cek.rows[0];
      if (!row || row.id_anak !== idAnak) {
        throw new NotFoundException('Rekomendasi tidak ditemukan untuk anak ini.');
      }
      if (row.status !== 'draf' && row.status !== 'ditolak') {
        throw new ConflictException(
          `Rekomendasi tidak dapat disusun ulang saat berstatus ${STATUS_LABEL[row.status] ?? row.status}.`,
        );
      }
    }

    // AI/lokal dipanggil di luar transaksi: bila gagal/timeout tidak ada draf tersimpan (UC-05 A3).
    const draft = await this.ai.generateDraft(konteks);

    const idRekomendasi = await this.db.transaction(async (client) => {
      let idBaru = dto.idRekomendasi;
      if (idBaru) {
        await client.query(
          `UPDATE rekomendasi
              SET id_kunjungan = $2, isi = $3, sangkalan = $4, pesan_kader = $5,
                  alasan_penolakan = NULL, catatan_keterbatasan = $6, sumber = $7,
                  status = 'draf', id_pembuat = $8, diperbarui_pada = now()
            WHERE id_rekomendasi = $1`,
          [
            idBaru,
            kunjungan.id,
            draft.isi,
            SANGKALAN,
            draft.pesanKader || null,
            draft.catatanKeterbatasan,
            draft.sumber,
            user.id,
          ],
        );
        await client.query(`DELETE FROM menu WHERE id_rekomendasi = $1`, [idBaru]);
      } else {
        const insert = await client.query<{ id_rekomendasi: string }>(
          `INSERT INTO rekomendasi
             (id_anak, id_kunjungan, isi, sangkalan, status, id_pembuat, pesan_kader,
              catatan_keterbatasan, sumber)
           VALUES ($1, $2, $3, $4, 'draf', $5, $6, $7, $8)
           RETURNING id_rekomendasi`,
          [
            idAnak,
            kunjungan.id,
            draft.isi,
            SANGKALAN,
            user.id,
            draft.pesanKader || null,
            draft.catatanKeterbatasan,
            draft.sumber,
          ],
        );
        idBaru = insert.rows[0].id_rekomendasi;
      }

      await this.simpanMenu(client, idBaru as string, draft.menu, katalog);

      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'susun_rekomendasi',
        objek: 'rekomendasi',
        idObjek: idBaru,
        detail: { idAnak, sumber: draft.sumber, jumlahMenu: draft.menu.length },
      });
      return idBaru as string;
    });

    return this.detail(user, idRekomendasi);
  }

  private async simpanMenu(
    client: PoolClient,
    idRekomendasi: string,
    menu: MenuDraft[],
    katalog: BahanKatalog[],
  ) {
    const peta = new Map(katalog.map((b) => [b.nama.toLowerCase(), b]));
    for (const item of menu) {
      const bahan = item.bahan
        .map((nama) => peta.get(nama.toLowerCase()))
        .filter((b): b is BahanKatalog => Boolean(b));
      const totalBiaya = bahan.reduce((sum, b) => sum + b.harga, 0);
      const m = await client.query<{ id_menu: string }>(
        `INSERT INTO menu (id_rekomendasi, periode, total_biaya, waktu_makan, nama, alasan_gizi)
         VALUES ($1, 'harian', $2, $3, $4, $5)
         RETURNING id_menu`,
        [idRekomendasi, totalBiaya, item.waktuMakan, item.nama, item.alasanGizi],
      );
      for (const b of bahan) {
        await client.query(
          `INSERT INTO menu_bahan (id_menu, id_bahan, jumlah) VALUES ($1, $2, 1)`,
          [m.rows[0].id_menu, b.id],
        );
      }
    }
  }

  private async ambilBaris(idRekomendasi: string): Promise<BarisRekomendasi | null> {
    const hasil = await this.db.query<BarisRekomendasi>(
      `${SQL_REKOMENDASI} WHERE r.id_rekomendasi = $1`,
      [idRekomendasi],
    );
    return hasil.rows[0] ?? null;
  }

  private async bentukDetail(row: BarisRekomendasi, hariIni: string) {
    const menuRows = await this.db.query<{
      id_menu: string;
      waktu_makan: string | null;
      nama: string | null;
      total_biaya: number;
      alasan_gizi: string | null;
    }>(
      `SELECT id_menu, waktu_makan, nama, total_biaya, alasan_gizi
         FROM menu WHERE id_rekomendasi = $1
        ORDER BY CASE waktu_makan WHEN 'pagi' THEN 1 WHEN 'siang' THEN 2 WHEN 'malam' THEN 3 ELSE 4 END`,
      [row.id_rekomendasi],
    );
    const menu = [];
    for (const m of menuRows.rows) {
      const bahan = await this.db.query<{
        id_bahan: string;
        nama: string;
        harga: number;
        alergen: string[];
        jumlah: number;
      }>(
        `SELECT b.id_bahan, b.nama, b.harga, b.alergen, mb.jumlah
           FROM menu_bahan mb
           JOIN bahan_makanan b ON b.id_bahan = mb.id_bahan
          WHERE mb.id_menu = $1`,
        [m.id_menu],
      );
      menu.push({
        id: m.id_menu,
        waktuMakan: m.waktu_makan,
        nama: m.nama,
        totalBiaya: m.total_biaya,
        alasanGizi: m.alasan_gizi,
        bahan: bahan.rows.map((b) => ({
          id: b.id_bahan,
          nama: b.nama,
          harga: b.harga,
          alergen: b.alergen ?? [],
          jumlah: b.jumlah,
        })),
      });
    }
    const idKonsulenAktif = await this.notifications.idKonsulenPosyandu(row.id_posyandu);
    const konsulen = idKonsulenAktif.length
      ? await this.db.query<{ nama: string; nomor_sip: string | null }>(
          `SELECT p.nama, ks.nomor_sip
             FROM konsulen ks
             JOIN pengguna p ON p.id_pengguna = ks.id_pengguna
            WHERE ks.id_pengguna = $1`,
          [idKonsulenAktif[0]],
        )
      : { rows: [] as { nama: string; nomor_sip: string | null }[] };
    const kunjungan = row.id_kunjungan
      ? (await this.children.riwayatKunjungan(row.id_anak)).find((k) => k.id === row.id_kunjungan) ?? null
      : (await this.children.riwayatKunjungan(row.id_anak)).slice(-1)[0] ?? null;
    return {
      id: row.id_rekomendasi,
      idAnak: row.id_anak,
      status: row.status,
      statusLabel: STATUS_LABEL[row.status] ?? row.status,
      isi: row.isi,
      sangkalan: row.sangkalan ?? SANGKALAN,
      pesanKader: row.pesan_kader,
      alasanPenolakan: row.alasan_penolakan,
      catatanKeterbatasan: row.catatan_keterbatasan,
      sumber: row.sumber,
      dibuatPada: row.dibuat_pada,
      diperbaruiPada: row.diperbarui_pada,
      waktuValidasi: row.waktu_validasi,
      validator: row.nama_validator,
      anak: {
        id: row.id_anak,
        nik: row.nik,
        nama: row.nama_anak,
        inisial: row.nama_anak.split(/\s+/).slice(0, 2).map((k) => k.charAt(0).toUpperCase()).join(''),
        jenisKelamin: row.jenis_kelamin,
        tanggalLahir: row.tanggal_lahir,
        umur: umurTeks(row.tanggal_lahir, hariIni),
        namaIbu: row.nama_ibu,
        idWali: row.id_wali,
        namaWali: row.nama_wali,
        posyandu: row.nama_posyandu,
        idPosyandu: row.id_posyandu,
        status: row.status_anak,
      },
      alergi: row.alergi,
      preferensi: row.preferensi,
      anggaranHarian: row.anggaran_harian,
      konsulenPosyandu: konsulen.rows[0]
        ? { nama: konsulen.rows[0].nama, nomorSip: konsulen.rows[0].nomor_sip }
        : null,
      kunjungan,
      menu,
      totalBiaya: menu.reduce((sum, m) => sum + m.totalBiaya, 0),
      hariIni,
    };
  }

  /** Daftar rekomendasi untuk anak (kader/konsulen semua status; wali hanya terbit). */
  async daftar(user: AuthUser, idAnak: string) {
    const hariIni = todayString();
    if (user.peran === 'orang_tua') {
      const anak = await this.children.wajibAnakWaliAktif(idAnak, user.id, hariIni);
      const consent = await this.children.consentTerkini(anak.id);
      if (!this.children.punyaLingkup(consent, 'rekomendasi_gizi')) {
        return { data: [] };
      }
      const rows = await this.db.query<BarisRekomendasi>(
        `${SQL_REKOMENDASI} WHERE r.id_anak = $1 AND r.status = 'terbit' ORDER BY r.dibuat_pada DESC`,
        [anak.id],
      );
      const data = [];
      for (const row of rows.rows) data.push(await this.bentukDetail(row, hariIni));
      return { data };
    }
    const anak = await this.children.wajibAnak(idAnak, user.idPosyandu, hariIni);
    const rows = await this.db.query<BarisRekomendasi>(
      `${SQL_REKOMENDASI} WHERE r.id_anak = $1 ORDER BY r.dibuat_pada DESC`,
      [anak.id],
    );
    const data = [];
    for (const row of rows.rows) data.push(await this.bentukDetail(row, hariIni));
    return { data };
  }

  async detail(user: AuthUser, idRekomendasi: string) {
    const hariIni = todayString();
    const row = await this.ambilBaris(idRekomendasi);
    if (!row) throw new NotFoundException('Rekomendasi tidak ditemukan.');
    if (user.peran === 'orang_tua') {
      if (row.id_wali !== user.id || row.status !== 'terbit') {
        throw new NotFoundException('Rekomendasi tidak ditemukan.');
      }
      await this.children.wajibAnakWaliAktif(row.id_anak, user.id, hariIni);
      const consent = await this.children.consentTerkini(row.id_anak);
      if (!this.children.punyaLingkup(consent, 'rekomendasi_gizi')) {
        throw new NotFoundException('Rekomendasi tidak ditemukan.');
      }
    } else if (row.id_posyandu !== user.idPosyandu) {
      throw new NotFoundException('Rekomendasi tidak ditemukan di Posyandu Anda.');
    }
    return this.bentukDetail(row, hariIni);
  }

  /** Kader mengubah draf / revisi setelah ditolak. */
  async ubah(user: AuthUser, idRekomendasi: string, dto: UbahRekomendasiDto) {
    const row = await this.ambilBaris(idRekomendasi);
    if (!row || row.id_posyandu !== user.idPosyandu) {
      throw new NotFoundException('Rekomendasi tidak ditemukan di Posyandu Anda.');
    }
    if (row.status !== 'draf' && row.status !== 'ditolak') {
      throw new ConflictException('Hanya draf atau rekomendasi yang ditolak yang dapat diubah.');
    }
    const isiBaru = dto.isi !== undefined ? dto.isi.trim() : row.isi;
    if (isiBaru.length < 20) {
      throw new BadRequestException('Isi rekomendasi minimal 20 karakter.');
    }
    const pesanBaru = dto.pesanKader !== undefined ? dto.pesanKader.trim() || null : row.pesan_kader;
    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE rekomendasi
            SET isi = $2, pesan_kader = $3, status = 'draf', alasan_penolakan = NULL,
                diperbarui_pada = now()
          WHERE id_rekomendasi = $1`,
        [idRekomendasi, isiBaru, pesanBaru],
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'ubah_rekomendasi',
        objek: 'rekomendasi',
        idObjek: idRekomendasi,
        detail: { idAnak: row.id_anak },
      });
    });
    return this.detail(user, idRekomendasi);
  }

  /** Kader mengirim draf ke Konsulen → status Menunggu Validasi. */
  async kirim(user: AuthUser, idRekomendasi: string) {
    const row = await this.ambilBaris(idRekomendasi);
    if (!row || row.id_posyandu !== user.idPosyandu) {
      throw new NotFoundException('Rekomendasi tidak ditemukan di Posyandu Anda.');
    }
    if (row.status !== 'draf') {
      throw new ConflictException(
        `Hanya draf yang dapat dikirim untuk validasi (status saat ini: ${STATUS_LABEL[row.status] ?? row.status}).`,
      );
    }
    if (!row.isi || row.isi.trim().length < 20) {
      throw new BadRequestException('Isi rekomendasi belum lengkap.');
    }
    const menu = await this.db.query(`SELECT 1 FROM menu WHERE id_rekomendasi = $1`, [idRekomendasi]);
    if (menu.rows.length === 0) {
      throw new BadRequestException('Menu harian belum tersusun.');
    }

    const konsulen = await this.notifications.idKonsulenPosyandu(row.id_posyandu);
    if (konsulen.length === 0) {
      throw new ConflictException(
        'Posyandu belum memiliki Konsulen binaan. Rekomendasi belum dapat divalidasi.',
      );
    }

    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE rekomendasi SET status = 'menunggu_validasi', diperbarui_pada = now()
          WHERE id_rekomendasi = $1`,
        [idRekomendasi],
      );
      for (const idKonsulen of konsulen) {
        await this.notifications.kirim(
          {
            idPengguna: idKonsulen,
            jenis: 'rekomendasi_diajukan',
            judul: 'Draf rekomendasi menunggu validasi',
            isi: `${row.nama_anak} · menunggu validasi Konsulen.`,
            tautan: `/konsulen/tinjauan?tab=validasi&rekomendasi=${idRekomendasi}`,
            kunciDedupe: `rekomendasi_diajukan:${idRekomendasi}:${idKonsulen}`,
          },
          client,
        );
      }
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'kirim_rekomendasi',
        objek: 'rekomendasi',
        idObjek: idRekomendasi,
        detail: { idAnak: row.id_anak },
      });
    });
    return this.detail(user, idRekomendasi);
  }

  /** Konsulen: antrean rekomendasi Menunggu Validasi di Posyandu binaan. */
  async antreanValidasi(user: AuthUser) {
    const hariIni = todayString();
    const rows = await this.db.query<BarisRekomendasi>(
      `${SQL_REKOMENDASI}
        WHERE r.status = 'menunggu_validasi' AND a.id_posyandu = $1
        ORDER BY r.dibuat_pada DESC`,
      [user.idPosyandu],
    );
    const items = [];
    for (const row of rows.rows) items.push(await this.bentukDetail(row, hariIni));
    return {
      ringkasan: { total: items.length, menungguValidasi: items.length },
      items,
    };
  }

  /** Konsulen: detail rekomendasi (semua status) untuk layar validasi. */
  async detailValidasi(user: AuthUser, idRekomendasi: string) {
    const row = await this.ambilBaris(idRekomendasi);
    if (!row || row.id_posyandu !== user.idPosyandu) {
      throw new NotFoundException('Rekomendasi tidak ditemukan di Posyandu binaan Anda.');
    }
    return this.bentukDetail(row, todayString());
  }

  /** UC-14: Konsulen menyetujui draf → Terpublikasi + notifikasi Kader & Wali. */
  async setujui(user: AuthUser, idRekomendasi: string) {
    const row = await this.ambilBaris(idRekomendasi);
    if (!row || row.id_posyandu !== user.idPosyandu) {
      throw new NotFoundException('Rekomendasi tidak ditemukan di Posyandu binaan Anda.');
    }
    if (row.status !== 'menunggu_validasi') {
      throw new ConflictException(
        `Rekomendasi tidak dapat disetujui karena status saat ini ${STATUS_LABEL[row.status] ?? row.status}.`,
      );
    }
    const consentWali = row.id_wali ? await this.children.consentTerkini(row.id_anak) : null;
    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE rekomendasi
            SET status = 'terbit', id_validator = $2, waktu_validasi = now(),
                alasan_penolakan = NULL, diperbarui_pada = now()
          WHERE id_rekomendasi = $1`,
        [idRekomendasi, user.id],
      );
      if (row.id_pembuat) {
        await this.notifications.kirim(
          {
            idPengguna: row.id_pembuat,
            jenis: 'rekomendasi_terbit',
            judul: `Rekomendasi Gizi ${row.nama_anak} disetujui`,
            isi: `${user.nama} menyetujui dan menerbitkan rekomendasi gizi ${row.nama_anak}.`,
            tautan: `/kader/rekomendasi/${row.id_anak}`,
            kunciDedupe: `rekomendasi_terbit:kader:${idRekomendasi}`,
          },
          client,
        );
      }
      if (row.id_wali && this.children.punyaLingkup(consentWali, 'rekomendasi_gizi')) {
        await this.notifications.kirim(
          {
            idPengguna: row.id_wali,
            jenis: 'rekomendasi_terbit',
            judul: `Rekomendasi Gizi ${row.nama_anak} terbit`,
            isi: `${row.nama_anak}: rekomendasi gizi telah divalidasi Konsulen dan dapat dibaca.`,
            tautan: `/wali/saran?anak=${row.id_anak}`,
            kunciDedupe: `rekomendasi_terbit:wali:${idRekomendasi}`,
          },
          client,
        );
      }
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'validasi_rekomendasi_setuju',
        objek: 'rekomendasi',
        idObjek: idRekomendasi,
        detail: { idAnak: row.id_anak },
      });
    });
    return this.detailValidasi(user, idRekomendasi);
  }

  /** UC-14 A1: Konsulen menolak draf dengan alasan wajib (min 20 karakter). */
  async tolak(user: AuthUser, idRekomendasi: string, alasan: string) {
    const row = await this.ambilBaris(idRekomendasi);
    if (!row || row.id_posyandu !== user.idPosyandu) {
      throw new NotFoundException('Rekomendasi tidak ditemukan di Posyandu binaan Anda.');
    }
    if (row.status !== 'menunggu_validasi') {
      throw new ConflictException(
        `Rekomendasi tidak dapat ditolak karena status saat ini ${STATUS_LABEL[row.status] ?? row.status}.`,
      );
    }
    const alasanBersih = alasan.trim();
    if (alasanBersih.length < 20) {
      throw new BadRequestException('Alasan penolakan minimal 20 karakter.');
    }
    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE rekomendasi
            SET status = 'ditolak', id_validator = $2, waktu_validasi = now(),
                alasan_penolakan = $3, diperbarui_pada = now()
          WHERE id_rekomendasi = $1`,
        [idRekomendasi, user.id, alasanBersih],
      );
      if (row.id_pembuat) {
        await this.notifications.kirim(
          {
            idPengguna: row.id_pembuat,
            jenis: 'rekomendasi_ditolak',
            judul: `Rekomendasi Gizi ${row.nama_anak} perlu revisi`,
            isi: `Konsulen menolak draf: ${alasanBersih}`,
            tautan: `/kader/rekomendasi/${row.id_anak}`,
            kunciDedupe: `rekomendasi_ditolak:${idRekomendasi}`,
          },
          client,
        );
      }
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'validasi_rekomendasi_tolak',
        objek: 'rekomendasi',
        idObjek: idRekomendasi,
        detail: { idAnak: row.id_anak, alasan: alasanBersih },
      });
    });
    return this.detailValidasi(user, idRekomendasi);
  }
}

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../../core/database/database.service';
import { AuditService } from '../../../core/audit/audit.service';
import { EmailService } from '../../../core/email/email.service';
import { NotificationsService } from '../../../core/notifications/notifications.service';
import { formatZ, inisial, umurTeks } from '../../../core/common/date.util';
import { buatTokenAcak, frontendUrl, hashToken, bolehTampilkanTautanDemo } from '../../../core/auth/token.util';
import { todayString } from '../../../core/common/date.util';
import { STATUS_INDEKS_LABEL } from '../../../core/common/status';
import { KALIMAT_ALERT, LANGKAH_ALERT } from '../../ridho/zscore/zscore.calculator';
import type { AlertLevel, JenisKelamin } from '../../ridho/zscore/zscore.types';
import type { AuthUser } from '../../../core/auth/auth.types';
import type { TambahAnakDto, TambahWaliDto, UbahAnakDto } from './dto/anak.dto';
import { KATALOG_CONSENT, SEMUA_KODE_CONSENT } from './consent-katalog';
import type { LingkupConsent } from './consent-katalog';

// Satu baris hasil query anak + kunjungan terakhir (dipakai di beberapa service).
export interface AnakRingkas {
  id: string;
  nik: string;
  nama: string;
  inisial: string;
  jenisKelamin: JenisKelamin;
  tanggalLahir: string;
  umur: string;
  namaIbu: string | null;
  posyandu: string;
  idPosyandu: string;
  alergi: string | null;
  preferensi: string | null;
  anggaranHarian: number | null;
  status: string;
  idWali: string | null;
  namaWali: string | null;
  consentStatus: string | null;
  consentWaktu: string | null;
  consentKeterangan: string | null;
  diukurHariIni: boolean;
  kunjunganTerakhir: KunjunganTerakhir | null;
}

export interface ConsentRingkas {
  id: string;
  jenis: string;
  status: string;
  waktuDiberikan: string | null;
  waktuDicabut: string | null;
  keterangan: string | null;
  dibuatPada: string;
  oleh: string | null;
  /** Kode lingkup yang disetujui/dicabut pada baris consent ini (lihat consent-katalog). */
  lingkup: string[] | null;
}

export interface RincianConsent extends LingkupConsent {
  disetujui: boolean;
  waktuDiberikan: string | null;
  waktuDicabut: string | null;
}

export interface IndeksRiwayat {
  kunci: 'bbu' | 'tbu' | 'bbtb';
  label: string;
  z: number;
  zTeks: string;
  kategori: string;
  status: string;
  statusLabel: string;
}

export interface RiwayatKunjungan {
  id: string;
  tanggalUkur: string;
  beratKg: number;
  tinggiCm: number;
  caraUkur: string;
  kondisi: string | null;
  catatan: string | null;
  versiTabel: string;
  alert: AlertLevel;
  alertLabel: string;
  kalimat: string;
  langkahBerikutnya: string;
  indeks: IndeksRiwayat[];
}

export interface KunjunganTerakhir {
  id: string;
  tanggalUkur: string;
  beratKg: number;
  tinggiCm: number;
  alert: AlertLevel | null;
  alertLabel: string | null;
  zBbu: number | null;
  zTbu: number | null;
  zBbtb: number | null;
  kategoriBbu: string | null;
  kategoriTbu: string | null;
  kategoriBbtb: string | null;
  statusBbu: string | null;
  statusTbu: string | null;
  statusBbtb: string | null;
}

const ALERT_LABEL: Record<string, string> = {
  aman: 'Aman',
  pemantauan: 'Perlu Pemantauan',
  konsultasi: 'Perlu Konsultasi',
};

// Query dasar anak milik satu Posyandu, dengan kunjungan terakhir, hasil gizi,
// dan consent terbaru.
const SQL_ANAK = `
  SELECT a.id_anak, a.nik, a.nama, a.jenis_kelamin, a.tanggal_lahir::text AS tanggal_lahir,
         a.nama_ibu, a.alergi, a.preferensi, a.anggaran_harian, a.status,
         a.id_posyandu, p.nama AS posyandu,
         a.id_wali, w.nama AS nama_wali,
         c.status::text AS consent_status, c.waktu_diberikan::text AS consent_waktu,
         c.keterangan AS consent_keterangan,
         k.id_kunjungan, k.tanggal_ukur::text AS tanggal_ukur, k.berat_kg, k.tinggi_cm,
         h.alert, h.z_bbu, h.z_tbu, h.z_bbtb,
         h.kategori_bbu, h.kategori_tbu, h.kategori_bbtb,
         h.status_bbu, h.status_tbu, h.status_bbtb
    FROM anak a
    JOIN posyandu p ON p.id_posyandu = a.id_posyandu
    LEFT JOIN pengguna w ON w.id_pengguna = a.id_wali
    LEFT JOIN LATERAL (
      SELECT * FROM consent cc
       WHERE cc.id_anak = a.id_anak
       ORDER BY cc.dibuat_pada DESC
       LIMIT 1
    ) c ON true
    LEFT JOIN LATERAL (
      SELECT * FROM kunjungan k
       WHERE k.id_anak = a.id_anak
       ORDER BY k.tanggal_ukur DESC, k.dibuat_pada DESC
       LIMIT 1
    ) k ON true
    LEFT JOIN hasil_gizi h ON h.id_kunjungan = k.id_kunjungan
`;

interface BarisAnak {
  id_anak: string;
  nik: string;
  nama: string;
  jenis_kelamin: JenisKelamin;
  tanggal_lahir: string;
  nama_ibu: string | null;
  alergi: string | null;
  preferensi: string | null;
  anggaran_harian: number | null;
  status: string;
  id_posyandu: string;
  posyandu: string;
  id_wali: string | null;
  nama_wali: string | null;
  consent_status: string | null;
  consent_waktu: string | null;
  consent_keterangan: string | null;
  id_kunjungan: string | null;
  tanggal_ukur: string | null;
  berat_kg: number | null;
  tinggi_cm: number | null;
  alert: AlertLevel | null;
  z_bbu: number | null;
  z_tbu: number | null;
  z_bbtb: number | null;
  kategori_bbu: string | null;
  kategori_tbu: string | null;
  kategori_bbtb: string | null;
  status_bbu: string | null;
  status_tbu: string | null;
  status_bbtb: string | null;
}

function petakanAnak(baris: BarisAnak, hariIni: string): AnakRingkas {
  return {
    id: baris.id_anak,
    nik: baris.nik,
    nama: baris.nama,
    inisial: inisial(baris.nama),
    jenisKelamin: baris.jenis_kelamin,
    tanggalLahir: baris.tanggal_lahir,
    umur: umurTeks(baris.tanggal_lahir, hariIni),
    namaIbu: baris.nama_ibu,
    posyandu: baris.posyandu,
    idPosyandu: baris.id_posyandu,
    alergi: baris.alergi,
    preferensi: baris.preferensi,
    anggaranHarian: baris.anggaran_harian,
    status: baris.status,
    idWali: baris.id_wali,
    namaWali: baris.nama_wali,
    consentStatus: baris.consent_status,
    consentWaktu: baris.consent_waktu,
    consentKeterangan: baris.consent_keterangan,
    diukurHariIni: baris.tanggal_ukur === hariIni,
    kunjunganTerakhir: baris.id_kunjungan
      ? {
          id: baris.id_kunjungan,
          tanggalUkur: baris.tanggal_ukur as string,
          beratKg: baris.berat_kg as number,
          tinggiCm: baris.tinggi_cm as number,
          alert: baris.alert,
          alertLabel: baris.alert ? ALERT_LABEL[baris.alert] : null,
          zBbu: baris.z_bbu,
          zTbu: baris.z_tbu,
          zBbtb: baris.z_bbtb,
          kategoriBbu: baris.kategori_bbu,
          kategoriTbu: baris.kategori_tbu,
          kategoriBbtb: baris.kategori_bbtb,
          statusBbu: baris.status_bbu,
          statusTbu: baris.status_tbu,
          statusBbtb: baris.status_bbtb,
        }
      : null,
  };
}

function profilLengkap(alergi: string | null, preferensi: string | null, anggaran: number | null): boolean {
  return Boolean(alergi && alergi.trim() && preferensi && preferensi.trim() && anggaran !== null);
}

@Injectable()
export class ChildrenService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly email: EmailService,
  ) {}

  async undanganWaliTerkini(idWali: string | null) {
    if (!idWali) return null;
    const hasil = await this.db.query<{
      id_undangan: string;
      email: string;
      username: string;
      nama: string;
      kedaluwarsa: string;
      dipakai: boolean;
      dibatalkan_pada: string | null;
      dibuat_pada: string;
      status_akun: string;
    }>(
      `SELECT u.id_undangan, u.email, u.username, u.nama, u.kedaluwarsa::text AS kedaluwarsa,
              u.dipakai, u.dibatalkan_pada::text AS dibatalkan_pada, u.dibuat_pada::text AS dibuat_pada,
              p.status_akun
         FROM undangan_wali u
         JOIN pengguna p ON p.id_pengguna = u.id_wali
        WHERE u.id_wali = $1
        ORDER BY u.dibuat_pada DESC
        LIMIT 1`,
      [idWali],
    );
    const r = hasil.rows[0];
    if (!r) return null;
    const kedaluwarsa = new Date(r.kedaluwarsa).getTime() < Date.now();
    const status = r.dipakai || r.status_akun === 'aktif'
      ? 'aktif'
      : r.dibatalkan_pada
        ? 'dibatalkan'
        : kedaluwarsa
          ? 'kedaluwarsa'
          : 'menunggu';
    return { id: r.id_undangan, email: r.email, username: r.username, nama: r.nama, kedaluwarsa: r.kedaluwarsa, dibuatPada: r.dibuat_pada, status };
  }

  /** Semua anak di Posyandu milik Kader/Konsulen (RBAC per Posyandu). */
  async daftarAnak(idPosyandu: string, hariIni: string): Promise<AnakRingkas[]> {
    const hasil = await this.db.query<BarisAnak>(
      `${SQL_ANAK} WHERE a.id_posyandu = $1 ORDER BY a.nama ASC`,
      [idPosyandu],
    );
    return hasil.rows.map((baris) => petakanAnak(baris, hariIni));
  }

  /** Satu anak; mengembalikan null bila anak tidak ada atau beda Posyandu. */
  async cariAnak(idAnak: string, idPosyandu: string | null, hariIni: string): Promise<AnakRingkas | null> {
    const hasil = await this.db.query<BarisAnak>(
      `${SQL_ANAK} WHERE a.id_anak = $1 AND ($2::uuid IS NULL OR a.id_posyandu = $2)`,
      [idAnak, idPosyandu],
    );
    const baris = hasil.rows[0];
    return baris ? petakanAnak(baris, hariIni) : null;
  }

  async wajibAnak(idAnak: string, idPosyandu: string | null, hariIni: string): Promise<AnakRingkas> {
    const anak = await this.cariAnak(idAnak, idPosyandu, hariIni);
    if (!anak) {
      throw new NotFoundException('Data anak tidak ditemukan di Posyandu Anda.');
    }
    return anak;
  }

  /** Semua anak milik wali yang sedang login (semua status consent). */
  async daftarAnakWali(idWali: string, hariIni: string): Promise<AnakRingkas[]> {
    const hasil = await this.db.query<BarisAnak>(
      `${SQL_ANAK} WHERE a.id_wali = $1 ORDER BY a.nama ASC`,
      [idWali],
    );
    return hasil.rows.map((baris) => petakanAnak(baris, hariIni));
  }

  async wajibAnakMilikWali(idAnak: string, idWali: string, hariIni: string): Promise<AnakRingkas> {
    const semua = await this.daftarAnakWali(idWali, hariIni);
    const anak = semua.find((item) => item.id === idAnak);
    if (!anak) {
      throw new NotFoundException('Data anak tidak ditemukan pada akun wali Anda.');
    }
    return anak;
  }

  /** Wali hanya boleh membaca data pertumbuhan anak bila consent terbaru aktif. */
  async wajibAnakWaliAktif(idAnak: string, idWali: string, hariIni: string): Promise<AnakRingkas> {
    const anak = await this.wajibAnakMilikWali(idAnak, idWali, hariIni);
    if (anak.consentStatus !== 'aktif') {
      throw new NotFoundException('Data pertumbuhan anak belum dapat diakses karena consent belum aktif.');
    }
    return anak;
  }


  /** Akun wali yang tertaut ke anak (untuk halaman detail Kader/Konsulen). */
  async infoWali(idWali: string | null) {
    if (!idWali) return null;
    const hasil = await this.db.query<{
      id_pengguna: string;
      nama: string;
      email: string;
      username: string | null;
      kontak: string | null;
      status_akun: string;
    }>(
      `SELECT p.id_pengguna, p.nama, p.email, p.username, COALESCE(ot.kontak, p.kontak) AS kontak, p.status_akun
         FROM pengguna p LEFT JOIN orang_tua ot ON ot.id_pengguna = p.id_pengguna
        WHERE p.id_pengguna = $1`,
      [idWali],
    );
    const r = hasil.rows[0];
    return r
      ? {
          id: r.id_pengguna,
          nama: r.nama,
          email: r.email,
          username: r.username,
          kontak: r.kontak,
          statusAkun: r.status_akun,
        }
      : null;
  }

  async consentTerkini(idAnak: string): Promise<ConsentRingkas | null> {
    const hasil = await this.db.query<{
      id_consent: string;
      jenis: string;
      status: string;
      waktu_diberikan: string | null;
      waktu_dicabut: string | null;
      keterangan: string | null;
      dibuat_pada: string;
      oleh: string | null;
      lingkup: string[] | null;
    }>(
      `SELECT c.id_consent, c.jenis, c.status::text AS status,
              c.waktu_diberikan::text AS waktu_diberikan, c.waktu_dicabut::text AS waktu_dicabut,
              c.keterangan, c.dibuat_pada::text AS dibuat_pada, p.nama AS oleh, c.lingkup
         FROM consent c
         LEFT JOIN pengguna p ON p.id_pengguna = c.id_wali
        WHERE c.id_anak = $1
        ORDER BY c.dibuat_pada DESC
        LIMIT 1`,
      [idAnak],
    );
    const r = hasil.rows[0];
    if (!r) return null;
    return {
      id: r.id_consent,
      jenis: r.jenis,
      status: r.status,
      waktuDiberikan: r.waktu_diberikan,
      waktuDicabut: r.waktu_dicabut,
      keterangan: r.keterangan,
      dibuatPada: r.dibuat_pada,
      oleh: r.oleh,
      lingkup: r.lingkup ?? null,
    };
  }

  async riwayatConsent(idAnak: string): Promise<ConsentRingkas[]> {
    const hasil = await this.db.query<{
      id_consent: string;
      jenis: string;
      status: string;
      waktu_diberikan: string | null;
      waktu_dicabut: string | null;
      keterangan: string | null;
      dibuat_pada: string;
      oleh: string | null;
      lingkup: string[] | null;
    }>(
      `SELECT c.id_consent, c.jenis, c.status::text AS status,
              c.waktu_diberikan::text AS waktu_diberikan, c.waktu_dicabut::text AS waktu_dicabut,
              c.keterangan, c.dibuat_pada::text AS dibuat_pada, p.nama AS oleh, c.lingkup
         FROM consent c
         LEFT JOIN pengguna p ON p.id_pengguna = c.id_wali
        WHERE c.id_anak = $1
        ORDER BY c.dibuat_pada DESC`,
      [idAnak],
    );
    return hasil.rows.map((r) => ({
      id: r.id_consent,
      jenis: r.jenis,
      status: r.status,
      waktuDiberikan: r.waktu_diberikan,
      waktuDicabut: r.waktu_dicabut,
      keterangan: r.keterangan,
      dibuatPada: r.dibuat_pada,
      oleh: r.oleh,
      lingkup: r.lingkup ?? null,
    }));
  }

  /** Daftar kode lingkup consent yang berlaku untuk baris consent (fallback baris lama = semua). */
  lingkupKonsent(consent: ConsentRingkas | null): string[] {
    if (!consent) return [];
    if (consent.lingkup && consent.lingkup.length > 0) return consent.lingkup;
    if (consent.status === 'aktif' || consent.status === 'dicabut' || consent.status === 'diajukan_hapus') {
      return [...SEMUA_KODE_CONSENT];
    }
    return [];
  }

  /** Apakah consent aktif mencakup kode lingkup tertentu. */
  punyaLingkup(consent: ConsentRingkas | null, kode: string): boolean {
    if (!consent || consent.status !== 'aktif') return false;
    return this.lingkupKonsent(consent).includes(kode);
  }

  /** Rincian katalog consent + status persetujuan per lingkup untuk anak. */
  async rincianConsent(idAnak: string): Promise<RincianConsent[]> {
    const consent = await this.consentTerkini(idAnak);
    const status = consent?.status ?? 'menunggu';
    const berlaku = new Set(this.lingkupKonsent(consent));
    return KATALOG_CONSENT.map((item) => {
      const termasuk = berlaku.has(item.kode);
      if (status === 'aktif') {
        return {
          ...item,
          disetujui: termasuk,
          waktuDiberikan: termasuk ? consent?.waktuDiberikan ?? consent?.dibuatPada ?? null : null,
          waktuDicabut: null,
        };
      }
      if (status === 'dicabut') {
        return {
          ...item,
          disetujui: false,
          waktuDiberikan: null,
          waktuDicabut: termasuk ? consent?.waktuDicabut ?? consent?.dibuatPada ?? null : null,
        };
      }
      return { ...item, disetujui: false, waktuDiberikan: null, waktuDicabut: null };
    });
  }

  /** UC-02: Kader menambah anak dan menautkan akun wali yang sudah terdaftar di Posyandu. */
  async buatAnak(user: AuthUser, dto: TambahAnakDto) {
    if (user.statusKader !== 'aktif' || !user.idPosyandu) {
      throw new BadRequestException('Akun Kader belum terverifikasi di Posyandu.');
    }
    const hariIni = todayString();
    const nik = dto.nik.trim();
    if (!/^\d{16}$/.test(nik)) {
      throw new BadRequestException('NIK anak harus 16 digit angka.');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.tanggalLahir) || dto.tanggalLahir > hariIni) {
      throw new BadRequestException('Tanggal lahir tidak valid atau melewati hari ini.');
    }
    const cekNik = await this.db.query(`SELECT 1 FROM anak WHERE nik = $1`, [nik]);
    if (cekNik.rows.length > 0) {
      throw new ConflictException('NIK anak sudah terdaftar.');
    }

    const wali = await this.db.query<{
      id_pengguna: string;
      nama: string;
      email: string;
      username: string | null;
      status_akun: string;
    }>(
      `SELECT p.id_pengguna, p.nama, p.email, p.username, p.status_akun
         FROM pengguna p
         JOIN orang_tua ot ON ot.id_pengguna = p.id_pengguna
        WHERE p.id_pengguna = $1 AND p.peran = 'orang_tua'
          AND ot.id_posyandu = $2
        LIMIT 1`,
      [dto.wali.idWali, user.idPosyandu],
    );
    const w = wali.rows[0];
    if (!w) {
      throw new BadRequestException(
        'Akun wali tidak ditemukan di Posyandu Anda. Buat akun wali terlebih dahulu melalui menu Akun wali.',
      );
    }

    const hasil = await this.db.transaction(async (client) => {
      const anak = await client.query<{ id_anak: string }>(
        `INSERT INTO anak (nik, nama, jenis_kelamin, tanggal_lahir, nama_ibu, id_posyandu, id_wali, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'menunggu_consent')
         RETURNING id_anak`,
        [
          nik,
          dto.nama.trim(),
          dto.jenisKelamin,
          dto.tanggalLahir,
          dto.namaIbu?.trim() || null,
          user.idPosyandu,
          w.id_pengguna,
        ],
      );
      const idAnak = anak.rows[0].id_anak;
      await client.query(
        `INSERT INTO consent (id_anak, id_wali, jenis, status, keterangan)
         VALUES ($1, $2, 'pemrosesan_data', 'menunggu', 'Permintaan consent saat pendaftaran anak')`,
        [idAnak, w.id_pengguna],
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'tambah_anak',
        objek: 'anak',
        idObjek: idAnak,
        detail: { nama: dto.nama.trim(), nik, idWali: w.id_pengguna },
      });
      return { idAnak, idWali: w.id_pengguna, namaWali: w.nama, email: w.email, username: w.username, statusAktivasi: w.status_akun };
    });

    // Permintaan consent dikirim ke akun wali (notifikasi reset agar tetap tampil di daftar).
    await this.db.query(
      `INSERT INTO notifikasi (id_pengguna, jenis, kanal, judul, isi, tautan, kunci_dedupe)
       VALUES ($1, 'consent_request', 'dalam_aplikasi', 'Permintaan persetujuan data', $2, '/wali/consent', $3)
       ON CONFLICT (kunci_dedupe) DO NOTHING`,
      [
        hasil.idWali,
        `Kader ${user.nama} mendaftarkan ${dto.nama.trim()} dan menautkan ke akun Anda. Mohon berikan persetujuan pengolahan data.`,
        `consent_request:${hasil.idAnak}`,
      ],
    );

    const anak = await this.wajibAnak(hasil.idAnak, user.idPosyandu, hariIni);
    const consent = await this.consentTerkini(hasil.idAnak);
    const undangan = await this.undanganWaliTerkini(hasil.idWali);
    return {
      anak,
      wali: {
        id: hasil.idWali,
        nama: hasil.namaWali,
        email: hasil.email,
        username: hasil.username,
        dibuatBaru: false,
        statusAktivasi: w.status_akun,
        undangan: undangan
          ? { id: undangan.id, status: undangan.status, kedaluwarsa: undangan.kedaluwarsa }
          : null,
      },
      consent,
    };
  }

  /** Daftar akun wali di Posyandu (untuk panel Kader). */
  async daftarWali(idPosyandu: string) {
    const hasil = await this.db.query<{
      id_pengguna: string;
      nama: string;
      email: string;
      username: string | null;
      kontak: string | null;
      status_akun: string;
      dibuat_pada: string;
      jumlah_anak: number;
    }>(
      `SELECT p.id_pengguna, p.nama, p.email, p.username, COALESCE(ot.kontak, p.kontak) AS kontak,
              p.status_akun, p.dibuat_pada::text AS dibuat_pada,
              (SELECT COUNT(*)::int FROM anak a WHERE a.id_wali = p.id_pengguna) AS jumlah_anak
         FROM pengguna p
         JOIN orang_tua ot ON ot.id_pengguna = p.id_pengguna
        WHERE p.peran = 'orang_tua' AND ot.id_posyandu = $1
        ORDER BY p.dibuat_pada DESC`,
      [idPosyandu],
    );
    const wali = hasil.rows.map((r) => ({
      id: r.id_pengguna,
      nama: r.nama,
      email: r.email,
      username: r.username,
      kontak: r.kontak,
      statusAkun: r.status_akun,
      dibuatPada: r.dibuat_pada,
      jumlahAnak: r.jumlah_anak,
      undangan: null as null | { id: string; status: string; kedaluwarsa: string },
    }));
    const undangan = await this.db.query<{
      id_wali: string;
      id_undangan: string;
      status_akun: string;
      dipakai: boolean;
      dibatalkan_pada: string | null;
      kedaluwarsa: string;
    }>(
      `SELECT DISTINCT ON (u.id_wali) u.id_wali, u.id_undangan, p.status_akun, u.dipakai,
              u.dibatalkan_pada, u.kedaluwarsa::text AS kedaluwarsa
         FROM undangan_wali u
         JOIN pengguna p ON p.id_pengguna = u.id_wali
         JOIN orang_tua ot ON ot.id_pengguna = u.id_wali
        WHERE ot.id_posyandu = $1
        ORDER BY u.id_wali, u.dibuat_pada DESC`,
      [idPosyandu],
    );
    const peta = new Map(
      undangan.rows.map((u) => {
        const kedaluwarsa = new Date(u.kedaluwarsa).getTime() < Date.now();
        const status = u.dipakai || u.status_akun === 'aktif'
          ? 'aktif'
          : u.dibatalkan_pada
            ? 'dibatalkan'
            : kedaluwarsa
              ? 'kedaluwarsa'
              : 'menunggu';
        return [u.id_wali, { id: u.id_undangan, status, kedaluwarsa: u.kedaluwarsa }] as const;
      }),
    );
    return wali.map((w) => ({ ...w, undangan: peta.get(w.id) ?? null }));
  }

  /** Buat akun wali baru di Posyandu + kirim undangan aktivasi. */
  async buatWali(user: AuthUser, dto: TambahWaliDto) {
    if (user.statusKader !== 'aktif' || !user.idPosyandu) {
      throw new BadRequestException('Akun Kader belum terverifikasi di Posyandu.');
    }
    const nama = dto.nama.trim();
    const email = dto.email.trim().toLowerCase();
    const username = dto.username.trim().toLowerCase();
    const kontak = dto.kontak.trim();
    const duplikat = await this.db.query<{ id_pengguna: string }>(
      `SELECT id_pengguna FROM pengguna
        WHERE lower(email) = lower($1) OR lower(username) = lower($2)
        LIMIT 1`,
      [email, username],
    );
    if (duplikat.rows.length > 0) {
      throw new ConflictException('Email atau nama pengguna wali sudah terdaftar.');
    }
    const token = buatTokenAcak();
    const hasil = await this.db.transaction(async (client) => {
      const pengguna = await client.query<{ id_pengguna: string }>(
        `INSERT INTO pengguna (nama, email, username, kata_sandi_hash, peran, aktif, status_akun, kontak)
         VALUES ($1, $2, $3, NULL, 'orang_tua', false, 'menunggu_aktivasi', $4)
         RETURNING id_pengguna`,
        [nama, email, username, kontak],
      );
      const idWali = pengguna.rows[0].id_pengguna;
      await client.query(
        `INSERT INTO orang_tua (id_pengguna, kontak, id_posyandu) VALUES ($1, $2, $3)`,
        [idWali, kontak, user.idPosyandu],
      );
      const undangan = await client.query<{ id_undangan: string; kedaluwarsa: string }>(
        `INSERT INTO undangan_wali
           (id_anak, id_wali, id_posyandu, nama, email, username, kontak, token_hash, kedaluwarsa, dibuat_oleh)
         VALUES (NULL, $1, $2, $3, $4, $5, $6, $7, now() + interval '72 hours', $8)
         RETURNING id_undangan, kedaluwarsa::text AS kedaluwarsa`,
        [idWali, user.idPosyandu, nama, email, username, kontak, hashToken(token), user.id],
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'tambah_akun_wali',
        objek: 'pengguna',
        idObjek: idWali,
        detail: { nama, email, username },
      });
      return { idWali, idUndangan: undangan.rows[0].id_undangan, kedaluwarsa: undangan.rows[0].kedaluwarsa };
    });

    const tautan = `${frontendUrl()}/aktivasi?token=${token}`;
    await this.email.kirim({
      to: email,
      subject: 'Nuids — Undangan aktivasi akun wali',
      text: `Halo ${nama}, Kader ${user.nama} mengundang Anda membuat akun wali Nuids di ${user.namaPosyandu ?? 'Posyandu'}. Atur kata sandi Anda (username ${username}) melalui: ${tautan}. Setelah aktif, Anda dapat menyetujui pengolahan data anak saat anak ditautkan. Tautan berlaku 72 jam.`,
    });
    return {
      id: hasil.idWali,
      nama,
      email,
      username,
      kontak,
      statusAkun: 'menunggu_aktivasi',
      undangan: {
        id: hasil.idUndangan,
        status: 'menunggu',
        kedaluwarsa: hasil.kedaluwarsa,
        tautanDemo: bolehTampilkanTautanDemo() ? tautan : undefined,
      },
    };
  }

  private async waliMilikPosyandu(idWali: string, idPosyandu: string) {
    const hasil = await this.db.query<{
      id_pengguna: string;
      nama: string;
      email: string;
      username: string | null;
      kontak: string | null;
      status_akun: string;
    }>(
      `SELECT p.id_pengguna, p.nama, p.email, p.username, COALESCE(ot.kontak, p.kontak) AS kontak, p.status_akun
         FROM pengguna p
         JOIN orang_tua ot ON ot.id_pengguna = p.id_pengguna
        WHERE p.id_pengguna = $1 AND p.peran = 'orang_tua' AND ot.id_posyandu = $2
        LIMIT 1`,
      [idWali, idPosyandu],
    );
    const w = hasil.rows[0];
    if (!w) throw new NotFoundException('Akun wali tidak ditemukan di Posyandu Anda.');
    return w;
  }

  async kirimUlangUndanganWali(user: AuthUser, idWali: string) {
    if (user.statusKader !== 'aktif' || !user.idPosyandu) {
      throw new BadRequestException('Akun Kader belum terverifikasi di Posyandu.');
    }
    const wali = await this.waliMilikPosyandu(idWali, user.idPosyandu);
    if (wali.status_akun === 'aktif') {
      throw new ConflictException('Akun wali sudah aktif. Tidak perlu mengirim undangan.');
    }
    const token = buatTokenAcak();
    const kedaluwarsa = await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE undangan_wali SET dibatalkan_pada = now()
          WHERE id_wali = $1 AND dipakai = false AND dibatalkan_pada IS NULL`,
        [idWali],
      );
      const baru = await client.query<{ kedaluwarsa: string }>(
        `INSERT INTO undangan_wali
           (id_anak, id_wali, id_posyandu, nama, email, username, kontak, token_hash, kedaluwarsa, dibuat_oleh)
         VALUES (NULL, $1, $2, $3, $4, $5, $6, $7, now() + interval '72 hours', $8)
         RETURNING kedaluwarsa::text AS kedaluwarsa`,
        [
          idWali,
          user.idPosyandu,
          wali.nama,
          wali.email,
          wali.username ?? '',
          wali.kontak,
          hashToken(token),
          user.id,
        ],
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'kirim_ulang_undangan_wali',
        objek: 'pengguna',
        idObjek: idWali,
        detail: { email: wali.email },
      });
      return baru.rows[0].kedaluwarsa;
    });
    const tautan = `${frontendUrl()}/aktivasi?token=${token}`;
    await this.email.kirim({
      to: wali.email,
      subject: 'Nuids — Undangan aktivasi akun wali',
      text: `Halo ${wali.nama}, Kader ${user.nama} mengirim ulang undangan aktivasi akun wali Anda di ${user.namaPosyandu ?? 'Posyandu'}. Atur kata sandi Anda (username ${wali.username ?? ''}) melalui: ${tautan}. Tautan berlaku 72 jam.`,
    });
    return { ok: true, kedaluwarsa, tautanDemo: bolehTampilkanTautanDemo() ? tautan : undefined };
  }

  async batalkanUndanganWali(user: AuthUser, idWali: string) {
    if (user.statusKader !== 'aktif' || !user.idPosyandu) {
      throw new BadRequestException('Akun Kader belum terverifikasi di Posyandu.');
    }
    await this.waliMilikPosyandu(idWali, user.idPosyandu);
    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE undangan_wali SET dibatalkan_pada = now()
          WHERE id_wali = $1 AND dipakai = false AND dibatalkan_pada IS NULL`,
        [idWali],
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'batalkan_undangan_wali',
        objek: 'pengguna',
        idObjek: idWali,
        detail: {},
      });
    });
    return { ok: true };
  }

  /** UC-02 A1: Kader memperbarui data/profil anak; melengkapi profil mengaktifkan anak. */
  async perbaruiAnak(user: AuthUser, idAnak: string, dto: UbahAnakDto) {
    const hariIni = todayString();
    const anak = await this.wajibAnak(idAnak, user.idPosyandu, hariIni);
    if (dto.nik !== undefined) {
      const nik = dto.nik.trim();
      if (!/^\d{16}$/.test(nik)) throw new BadRequestException('NIK anak harus 16 digit angka.');
      const cek = await this.db.query(`SELECT 1 FROM anak WHERE nik = $1 AND id_anak <> $2`, [nik, idAnak]);
      if (cek.rows.length > 0) throw new ConflictException('NIK anak sudah terdaftar.');
    }
    if (dto.tanggalLahir !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.tanggalLahir) || dto.tanggalLahir > hariIni) {
        throw new BadRequestException('Tanggal lahir tidak valid.');
      }
    }
    if (dto.waliId !== undefined) {
      const ada = await this.db.query(
        `SELECT 1 FROM orang_tua WHERE id_pengguna = $1 AND id_posyandu = $2`,
        [dto.waliId, user.idPosyandu],
      );
      if (ada.rows.length === 0) throw new BadRequestException('Akun wali tidak ditemukan di Posyandu Anda.');
    }

    const alergiBaru = dto.alergi !== undefined ? dto.alergi.trim() || null : anak.alergi;
    const preferensiBaru = dto.preferensi !== undefined ? dto.preferensi.trim() || null : anak.preferensi;
    const anggaranBaru = dto.anggaranHarian !== undefined ? dto.anggaranHarian : anak.anggaranHarian;
    let statusBaru = anak.status;
    if (
      (anak.status === 'menunggu_profil' || anak.status === 'aktif') &&
      anak.consentStatus === 'aktif' &&
      profilLengkap(alergiBaru, preferensiBaru, anggaranBaru)
    ) {
      statusBaru = 'aktif';
    }

    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE anak SET
           nama = COALESCE($2, nama),
           nik = COALESCE($3, nik),
           tanggal_lahir = COALESCE($4, tanggal_lahir),
           jenis_kelamin = COALESCE($5, jenis_kelamin),
           nama_ibu = COALESCE($6, nama_ibu),
           alergi = $7,
           preferensi = $8,
           anggaran_harian = $9,
           id_wali = COALESCE($10, id_wali),
           status = $11
         WHERE id_anak = $1`,
        [
          idAnak,
          dto.nama?.trim() ?? null,
          dto.nik?.trim() ?? null,
          dto.tanggalLahir ?? null,
          dto.jenisKelamin ?? null,
          dto.namaIbu !== undefined ? dto.namaIbu.trim() || null : null,
          alergiBaru,
          preferensiBaru,
          anggaranBaru,
          dto.waliId ?? null,
          statusBaru,
        ],
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'ubah_anak',
        objek: 'anak',
        idObjek: idAnak,
        detail: { status: statusBaru, field: Object.keys(dto) },
      });
    });

    const baru = await this.wajibAnak(idAnak, user.idPosyandu, hariIni);
    return {
      anak: baru,
      consent: await this.consentTerkini(idAnak),
      riwayatConsent: await this.riwayatConsent(idAnak),
    };
  }

  /** UC-03 A2: Kader memproses permintaan hapus data dari wali. */
  async prosesHapusData(user: AuthUser, idAnak: string) {
    const hariIni = todayString();
    const anak = await this.wajibAnak(idAnak, user.idPosyandu, hariIni);
    const consent = await this.consentTerkini(idAnak);
    if (!consent || consent.status !== 'diajukan_hapus') {
      throw new ConflictException('Anak belum memiliki permintaan hapus data dari wali.');
    }
    await this.db.transaction(async (client) => {
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'proses_hapus_data',
        objek: 'anak',
        idObjek: idAnak,
        detail: { nama: anak.nama, nik: anak.nik },
      });
      await client.query(`DELETE FROM anak WHERE id_anak = $1`, [idAnak]);
    });
    return { ok: true };
  }

  /** Semua kunjungan anak (urut lama → baru) beserta hasil gizi. */
  async riwayatKunjungan(idAnak: string): Promise<RiwayatKunjungan[]> {
    const hasil = await this.db.query<{
      id_kunjungan: string;
      tanggal_ukur: string;
      berat_kg: number;
      tinggi_cm: number;
      cara_ukur: string;
      kondisi: string | null;
      catatan: string | null;
      id_versi_tabel: string;
      z_bbu: number;
      z_tbu: number;
      z_bbtb: number;
      kategori_bbu: string;
      kategori_tbu: string;
      kategori_bbtb: string;
      status_bbu: string;
      status_tbu: string;
      status_bbtb: string;
      alert: AlertLevel;
    }>(
      `SELECT k.id_kunjungan, k.tanggal_ukur::text AS tanggal_ukur, k.berat_kg, k.tinggi_cm,
              k.cara_ukur, k.kondisi, k.catatan,
              h.id_versi_tabel, h.z_bbu, h.z_tbu, h.z_bbtb,
              h.kategori_bbu, h.kategori_tbu, h.kategori_bbtb,
              h.status_bbu, h.status_tbu, h.status_bbtb, h.alert
         FROM kunjungan k
         JOIN hasil_gizi h ON h.id_kunjungan = k.id_kunjungan
        WHERE k.id_anak = $1
        ORDER BY k.tanggal_ukur ASC, k.dibuat_pada ASC`,
      [idAnak],
    );
    return hasil.rows.map((r) => ({
      id: r.id_kunjungan,
      tanggalUkur: r.tanggal_ukur,
      beratKg: r.berat_kg,
      tinggiCm: r.tinggi_cm,
      caraUkur: r.cara_ukur,
      kondisi: r.kondisi,
      catatan: r.catatan,
      versiTabel: r.id_versi_tabel,
      alert: r.alert,
      alertLabel: ALERT_LABEL[r.alert],
      kalimat: KALIMAT_ALERT[r.alert],
      langkahBerikutnya: LANGKAH_ALERT[r.alert],
      indeks: [
        {
          kunci: 'bbu',
          label: 'BB/U',
          z: r.z_bbu,
          zTeks: formatZ(r.z_bbu),
          kategori: r.kategori_bbu,
          status: r.status_bbu,
          statusLabel: STATUS_INDEKS_LABEL[r.status_bbu] ?? r.status_bbu,
        },
        {
          kunci: 'tbu',
          label: 'TB/U',
          z: r.z_tbu,
          zTeks: formatZ(r.z_tbu),
          kategori: r.kategori_tbu,
          status: r.status_tbu,
          statusLabel: STATUS_INDEKS_LABEL[r.status_tbu] ?? r.status_tbu,
        },
        {
          kunci: 'bbtb',
          label: 'BB/TB',
          z: r.z_bbtb,
          zTeks: formatZ(r.z_bbtb),
          kategori: r.kategori_bbtb,
          status: r.status_bbtb,
          statusLabel: STATUS_INDEKS_LABEL[r.status_bbtb] ?? r.status_bbtb,
        },
      ],
    }));
  }
}

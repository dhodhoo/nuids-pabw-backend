import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../../core/database/database.service';
import { AuditService } from '../../../core/audit/audit.service';
import { EmailService } from '../../../core/email/email.service';
import { NotificationsService } from '../../../core/notifications/notifications.service';
import { todayString } from '../../../core/common/date.util';
import { buatTokenAcak, frontendUrl, hashToken, bolehTampilkanTautanDemo } from '../../../core/auth/token.util';
import { AuthService } from './auth.service';
import { VerifikasiService } from './verifikasi.service';
import type { AuthUser } from '../../../core/auth/auth.types';
import type {
  AjakanKaderDto,
  AktivasiDto,
  DaftarKaderDto,
  DaftarKonsulenDto,
  PutusanTautanDto,
  TautanKonsulenDto,
  UbahPosyanduDto,
} from './dto/pendaftaran.dto';

const TTL_AJAKAN_JAM = 72;
const TTL_UNDANGAN_WALI_JAM = 72;

function pesanGanda(err: unknown): string | null {
  const e = err as { code?: string; constraint?: string; detail?: string } | null;
  if (!e || e.code !== '23505') return null;
  if ((e.constraint ?? '').includes('email')) return 'Email sudah terdaftar.';
  if ((e.constraint ?? '').includes('username')) return 'Nama pengguna sudah dipakai.';
  if ((e.constraint ?? '').includes('nip')) return 'NIP sudah terdaftar.';
  if ((e.constraint ?? '').includes('kode_wilayah')) return 'Kode wilayah sudah dipakai Posyandu lain.';
  return 'Data sudah terdaftar.';
}

@Injectable()
export class PendaftaranService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly notifications: NotificationsService,
    private readonly auth: AuthService,
    private readonly verifikasi: VerifikasiService,
  ) {}

  // ---------------------------------------------------------------------------
  // Daftar Posyandu (publik, untuk form klaim/gabung/tautan)
  // ---------------------------------------------------------------------------
  async daftarPosyandu(q?: string) {
    const kata = (q ?? '').trim();
    const hasil = await this.db.query<{
      id_posyandu: string;
      nama: string;
      alamat: string | null;
      kelurahan: string | null;
      kecamatan: string | null;
      kota: string | null;
      kode_wilayah: string | null;
      puskesmas: string | null;
      terklaim: boolean;
      jumlah_kader: number;
    }>(
      `SELECT p.id_posyandu, p.nama, p.alamat, p.kelurahan, p.kecamatan, p.kota, p.kode_wilayah, p.puskesmas,
              (p.diklaim_oleh IS NOT NULL) AS terklaim,
              (SELECT COUNT(*)::int FROM kader k WHERE k.id_posyandu = p.id_posyandu AND k.status = 'aktif') AS jumlah_kader
         FROM posyandu p
        WHERE ($1 = '' OR p.nama ILIKE '%' || $1 || '%' OR COALESCE(p.kode_wilayah, '') ILIKE '%' || $1 || '%'
               OR COALESCE(p.kota, '') ILIKE '%' || $1 || '%')
        ORDER BY p.nama ASC
        LIMIT 50`,
      [kata],
    );
    return {
      data: hasil.rows.map((r) => ({
        id: r.id_posyandu,
        nama: r.nama,
        alamat: r.alamat,
        kelurahan: r.kelurahan,
        kecamatan: r.kecamatan,
        kota: r.kota,
        kodeWilayah: r.kode_wilayah,
        puskesmas: r.puskesmas,
        terklaim: r.terklaim,
        jumlahKader: r.jumlah_kader,
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Pendaftaran Kader: klaim Posyandu (langsung aktif) atau ajukan gabung
  // ---------------------------------------------------------------------------
  async daftarKader(dto: DaftarKaderDto) {
    if (!VerifikasiService.validNik(dto.nik)) {
      throw new BadRequestException('NIK harus 16 digit angka.');
    }
    if (!VerifikasiService.validNip(dto.nip)) {
      throw new BadRequestException('NIP harus 18 digit angka.');
    }
    const email = dto.email.trim().toLowerCase();
    const username = dto.username.trim().toLowerCase();
    const hash = await bcrypt.hash(dto.kataSandi, 10);

    try {
      const hasil = await this.db.transaction(async (client) => {
        await this.cekUnik(client, { email, username, nip: dto.nip });
        if (dto.mode === 'klaim') {
          const klaim = dto.posyandu;
          if (!klaim) throw new BadRequestException('Data Posyandu wajib diisi untuk klaim.');
          let idPosyandu = klaim.idPosyandu ?? null;
          if (idPosyandu) {
            const pos = await client.query<{ diklaim_oleh: string | null; nama: string }>(
              `SELECT diklaim_oleh::text AS diklaim_oleh, nama FROM posyandu WHERE id_posyandu = $1 FOR UPDATE`,
              [idPosyandu],
            );
            const row = pos.rows[0];
            if (!row) throw new NotFoundException('Posyandu tidak ditemukan.');
            const kaderAktif = await client.query(
              `SELECT 1 FROM kader WHERE id_posyandu = $1 AND status = 'aktif' LIMIT 1`,
              [idPosyandu],
            );
            if (row.diklaim_oleh || kaderAktif.rows.length > 0) {
              throw new ConflictException(
                'Posyandu sudah diklaim Kader lain. Minta ajakan dari Kader aktif Posyandu tersebut.',
              );
            }
          }
          const pengguna = await client.query<{ id_pengguna: string }>(
            `INSERT INTO pengguna (nama, email, username, kata_sandi_hash, peran, status_akun)
             VALUES ($1, $2, $3, $4, 'kader', 'aktif') RETURNING id_pengguna`,
            [dto.nama.trim(), email, username, hash],
          );
          const idPengguna = pengguna.rows[0].id_pengguna;
          if (!idPosyandu) {
            const duplikat = await client.query(
              `SELECT 1 FROM posyandu WHERE kode_wilayah = $1 OR (lower(nama) = lower($2) AND lower(COALESCE(kota, '')) = lower($3)) LIMIT 1`,
              [klaim.kodeWilayah, klaim.nama, klaim.kota],
            );
            if (duplikat.rows.length > 0) {
              throw new ConflictException(
                'Posyandu dengan nama/kode wilayah tersebut sudah terdaftar. Pilih mode Gabung Posyandu.',
              );
            }
            const pos = await client.query<{ id_posyandu: string }>(
              `INSERT INTO posyandu
                 (nama, alamat, kelurahan, kecamatan, kota, kode_wilayah, puskesmas, bukti,
                  diklaim_oleh, diklaim_pada, diverifikasi_oleh, diverifikasi_pada)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $9, now())
               RETURNING id_posyandu`,
              [
                klaim.nama?.trim(),
                klaim.alamat?.trim() || null,
                klaim.kelurahan?.trim() || null,
                klaim.kecamatan?.trim(),
                klaim.kota?.trim(),
                klaim.kodeWilayah,
                klaim.puskesmas?.trim(),
                dto.bukti.trim(),
                idPengguna,
              ],
            );
            idPosyandu = pos.rows[0].id_posyandu;
          } else {
            await client.query(
              `UPDATE posyandu
                  SET diklaim_oleh = $2, diklaim_pada = now(), diverifikasi_oleh = $2, diverifikasi_pada = now(),
                      bukti = COALESCE($3, bukti)
                WHERE id_posyandu = $1`,
              [idPosyandu, idPengguna, dto.bukti.trim()],
            );
          }
          await client.query(
            `INSERT INTO kader (id_pengguna, nip, id_posyandu, status, nik, kontak, bukti,
                                diputuskan_oleh, diputuskan_pada, diverifikasi_pada)
             VALUES ($1, $2, $3, 'aktif', $4, $5, $6, $1, now(), now())`,
            [idPengguna, dto.nip, idPosyandu, dto.nik, dto.kontak.trim(), dto.bukti.trim()],
          );
          await this.audit.logInTransaction(client, {
            idPengguna,
            aksi: 'daftar_kader_klaim_posyandu',
            objek: 'posyandu',
            idObjek: idPosyandu,
            detail: { namaPosyandu: klaim.nama ?? null, mode: klaim.idPosyandu ? 'klaim_posyandu_terdaftar' : 'posyandu_baru' },
          });
          return {
            status: 'aktif' as const,
            idPengguna,
            idPosyandu,
            pesan: 'Posyandu berhasil diklaim. Akun Kader langsung aktif sebagai Kader pemilik klaim.',
          };
        }

        // mode gabung: menunggu persetujuan/ajakan Kader aktif pada Posyandu tersebut
        const idPosyandu = dto.idPosyanduGabung as string;
        const pos = await client.query<{ id_posyandu: string; nama: string }>(
          `SELECT id_posyandu, nama FROM posyandu WHERE id_posyandu = $1`,
          [idPosyandu],
        );
        if (pos.rows.length === 0) throw new NotFoundException('Posyandu tidak ditemukan.');
        const kaderAktif = await client.query<{ id_pengguna: string }>(
          `SELECT k.id_pengguna FROM kader k JOIN pengguna p ON p.id_pengguna = k.id_pengguna
            WHERE k.id_posyandu = $1 AND k.status = 'aktif' AND p.aktif = true`,
          [idPosyandu],
        );
        if (kaderAktif.rows.length === 0) {
          throw new ConflictException(
            'Posyandu tersebut belum memiliki Kader aktif. Gunakan mode Klaim Posyandu baru.',
          );
        }
        const pengguna = await client.query<{ id_pengguna: string }>(
          `INSERT INTO pengguna (nama, email, username, kata_sandi_hash, peran, aktif, status_akun)
           VALUES ($1, $2, $3, $4, 'kader', true, 'menunggu_verifikasi') RETURNING id_pengguna`,
          [dto.nama.trim(), email, username, hash],
        );
        const idPengguna = pengguna.rows[0].id_pengguna;
        await client.query(
          `INSERT INTO kader (id_pengguna, nip, id_posyandu, status, nik, kontak, bukti)
           VALUES ($1, $2, $3, 'menunggu_verifikasi', $4, $5, $6)`,
          [idPengguna, dto.nip, idPosyandu, dto.nik, dto.kontak.trim(), dto.bukti.trim()],
        );
        for (const k of kaderAktif.rows) {
          await this.notifications.kirim(
            {
              idPengguna: k.id_pengguna,
              jenis: 'kader_baru',
              judul: 'Permintaan bergabung Kader',
              isi: `${dto.nama.trim()} (NIP ${dto.nip}) mengajukan bergabung ke ${pos.rows[0].nama}. Kirim ajakan agar akunnya terverifikasi.`,
              tautan: '/kader/posyandu',
              kunciDedupe: `kader_baru:${idPengguna}:${k.id_pengguna}`,
            },
            client,
          );
        }
        await this.audit.logInTransaction(client, {
          idPengguna,
          aksi: 'daftar_kader_gabung',
          objek: 'pengguna',
          idObjek: idPengguna,
          detail: { idPosyandu, nip: dto.nip },
        });
        return {
          status: 'menunggu_verifikasi' as const,
          idPengguna,
          idPosyandu,
          pesan:
            'Pendaftaran terkirim. Akun aktif setelah Kader Posyandu mengirim ajakan dan Anda menerimanya.',
        };
      });

      if (hasil.status === 'aktif') {
        const login = await this.auth.login(email, dto.kataSandi);
        return { ok: true, ...hasil, ...login };
      }
      return { ok: true, ...hasil };
    } catch (err) {
      const ganda = pesanGanda(err);
      if (ganda) throw new ConflictException(ganda);
      throw err;
    }
  }

  private async cekUnik(client: PoolClient, data: { email: string; username: string; nip: string; nik?: string }) {
    const cek = await client.query<{ email: string | null; username: string | null; nip: string | null; nik: string | null }>(
      `SELECT
         (SELECT email FROM pengguna WHERE lower(email) = lower($1) LIMIT 1) AS email,
         (SELECT username FROM pengguna WHERE lower(username) = lower($2) LIMIT 1) AS username,
         (SELECT nip FROM kader WHERE nip = $3 LIMIT 1) AS nip,
         (SELECT nik FROM kader WHERE nik = $4 LIMIT 1) AS nik`,
      [data.email, data.username, data.nip, data.nik ?? null],
    );
    const r = cek.rows[0];
    if (r.email) throw new ConflictException('Email sudah terdaftar.');
    if (r.username) throw new ConflictException('Nama pengguna sudah dipakai.');
    if (r.nip) throw new ConflictException('NIP sudah terdaftar.');
    if (r.nik) throw new ConflictException('NIK Kader sudah terdaftar.');
  }

  // ---------------------------------------------------------------------------
  // Pendaftaran Konsulen
  // ---------------------------------------------------------------------------
  async daftarKonsulen(dto: DaftarKonsulenDto) {
    if (!VerifikasiService.validSip(dto.nomorSip)) {
      throw new BadRequestException('Format nomor SIP tidak valid.');
    }
    const hariIni = todayString();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.masaBerlakuSip) || dto.masaBerlakuSip < hariIni) {
      throw new BadRequestException('Masa berlaku SIP tidak boleh kosong atau sudah lewat.');
    }
    if (dto.nik && !VerifikasiService.validNik(dto.nik)) {
      throw new BadRequestException('NIK harus 16 digit angka.');
    }
    const email = dto.email.trim().toLowerCase();
    const username = dto.username.trim().toLowerCase();
    const hash = await bcrypt.hash(dto.kataSandi, 10);
    try {
      const idPengguna = await this.db.transaction(async (client) => {
        await this.cekUnik(client, { email, username, nip: '' });
        const sipBersih = VerifikasiService.normalSip(dto.nomorSip);
        const adaSip = await client.query<{ nomor_sip: string }>(
          `SELECT nomor_sip FROM konsulen WHERE nomor_sip IS NOT NULL`,
        );
        const bentrok = adaSip.rows.some(
          (r) => r.nomor_sip && VerifikasiService.normalSip(r.nomor_sip) === sipBersih,
        );
        if (bentrok) throw new ConflictException('Nomor SIP sudah terdaftar.');
        const pengguna = await client.query<{ id_pengguna: string }>(
          `INSERT INTO pengguna (nama, email, username, kata_sandi_hash, peran, status_akun)
           VALUES ($1, $2, $3, $4, 'konsulen', 'menunggu_verifikasi') RETURNING id_pengguna`,
          [dto.nama.trim(), email, username, hash],
        );
        const id = pengguna.rows[0].id_pengguna;
        await client.query(
          `INSERT INTO konsulen (id_pengguna, nomor_sip, id_posyandu, status, masa_berlaku_sip,
                                 nomor_str, spesialisasi, institusi, kontak, bukti)
           VALUES ($1, $2, NULL, 'menunggu_verifikasi', $3, $4, $5, $6, $7, $8)`,
          [
            id,
            dto.nomorSip.trim(),
            dto.masaBerlakuSip,
            dto.nomorStr?.trim() || null,
            dto.spesialisasi.trim(),
            dto.institusi.trim(),
            dto.kontak.trim(),
            dto.bukti?.trim() || null,
          ],
        );
        await this.audit.logInTransaction(client, {
          idPengguna: id,
          aksi: 'daftar_konsulen',
          objek: 'pengguna',
          idObjek: id,
          detail: { nomorSip: dto.nomorSip.trim() },
        });
        return id;
      });
      const login = await this.auth.login(email, dto.kataSandi);
      return {
        ok: true,
        idPengguna,
        pesan:
          'Pendaftaran Konsulen berhasil. Ajukan tautan ke Posyandu; Kader Posyandu akan memverifikasi data SIP Anda.',
        ...login,
      };
    } catch (err) {
      const ganda = pesanGanda(err);
      if (ganda) throw new ConflictException(ganda);
      throw err;
    }
  }

  // ---------------------------------------------------------------------------
  // Ajakan Kader (verifikasi Kader baru oleh Kader aktif di Posyandu yang sama)
  // ---------------------------------------------------------------------------
  async infoAjakan(token: string) {
    const hasil = await this.db.query<{
      nama_posyandu: string;
      alamat: string | null;
      kota: string | null;
      kode_wilayah: string | null;
      nama_pengguna: string;
      email: string;
      nama_kader: string | null;
      nip: string | null;
      kedaluwarsa: string;
    }>(
      `SELECT p.nama AS nama_posyandu, p.alamat, p.kota, p.kode_wilayah,
              u.nama AS nama_pengguna, u.email, u.nama AS nama_kader,
              k.nip, a.kedaluwarsa::text AS kedaluwarsa
         FROM kader_ajakan a
         JOIN posyandu p ON p.id_posyandu = a.id_posyandu
         JOIN pengguna u ON u.id_pengguna = a.id_kader
         LEFT JOIN kader k ON k.id_pengguna = a.id_kader
        WHERE a.token_hash = $1 AND a.dipakai = false AND a.dibatalkan_pada IS NULL
          AND a.kedaluwarsa > now()
        LIMIT 1`,
      [hashToken(token)],
    );
    const r = hasil.rows[0];
    if (!r) throw new NotFoundException('Tautan ajakan tidak valid atau sudah kedaluwarsa.');
    return {
      valid: true,
      posyandu: {
        nama: r.nama_posyandu,
        alamat: r.alamat,
        kota: r.kota,
        kodeWilayah: r.kode_wilayah,
      },
      kader: { nama: r.nama_pengguna, email: r.email, nip: r.nip },
      kedaluwarsa: r.kedaluwarsa,
    };
  }

  async terimaAjakan(user: AuthUser, token: string) {
    if (user.peran !== 'kader') {
      throw new ForbiddenException('Hanya akun Kader yang dapat menerima ajakan ini.');
    }
    const hasil = await this.db.transaction(async (client) => {
      const a = await client.query<{
        id_ajakan: string;
        id_posyandu: string;
        id_kader: string;
        dibuat_oleh: string | null;
        nama_posyandu: string;
      }>(
        `SELECT a.id_ajakan, a.id_posyandu, a.id_kader, a.dibuat_oleh::text AS dibuat_oleh, p.nama AS nama_posyandu
           FROM kader_ajakan a
           JOIN posyandu p ON p.id_posyandu = a.id_posyandu
          WHERE a.token_hash = $1 AND a.dipakai = false AND a.dibatalkan_pada IS NULL
            AND a.kedaluwarsa > now()
          FOR UPDATE OF a`,
        [hashToken(token)],
      );
      const row = a.rows[0];
      if (!row) throw new NotFoundException('Tautan ajakan tidak valid atau sudah kedaluwarsa.');
      if (row.id_kader !== user.id) {
        throw new ForbiddenException('Tautan ajakan ini ditujukan untuk akun Kader lain.');
      }
      const kaderLama = await client.query<{ status: string }>(
        `SELECT status FROM kader WHERE id_pengguna = $1 FOR UPDATE`,
        [user.id],
      );
      if (kaderLama.rows[0]?.status === 'aktif') {
        throw new ConflictException('Akun Kader Anda sudah terverifikasi.');
      }
      await client.query(
        `UPDATE kader
            SET id_posyandu = $2, status = 'aktif', diverifikasi_pada = now(),
                diputuskan_oleh = $3, diputuskan_pada = now(), alasan = NULL
          WHERE id_pengguna = $1`,
        [user.id, row.id_posyandu, row.dibuat_oleh],
      );
      await client.query(
        `UPDATE pengguna SET aktif = true, status_akun = 'aktif' WHERE id_pengguna = $1`,
        [user.id],
      );
      await client.query(`UPDATE kader_ajakan SET dipakai = true WHERE id_ajakan = $1`, [row.id_ajakan]);
      if (row.dibuat_oleh) {
        await this.notifications.kirim(
          {
            idPengguna: row.dibuat_oleh,
            jenis: 'akun_diverifikasi',
            judul: 'Kader baru bergabung',
            isi: `${user.nama} menerima ajakan dan kini terverifikasi sebagai Kader ${row.nama_posyandu}.`,
            tautan: '/kader/posyandu',
            kunciDedupe: `akun_diverifikasi:kader:${user.id}`,
          },
          client,
        );
      }
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'terima_ajakan_kader',
        objek: 'kader_ajakan',
        idObjek: row.id_ajakan,
        detail: { idPosyandu: row.id_posyandu },
      });
      return row;
    });
    return {
      ok: true,
      idPosyandu: hasil.id_posyandu,
      namaPosyandu: hasil.nama_posyandu,
      pesan: `Akun Kader kini aktif di ${hasil.nama_posyandu}.`,
    };
  }

  // ---------------------------------------------------------------------------
  // Aktivasi undangan wali: setel kata sandi lalu langsung bisa menyetujui consent
  // ---------------------------------------------------------------------------
  private async cariUndanganWali(token: string) {
    const hasil = await this.db.query<{
      id_undangan: string;
      id_anak: string;
      id_wali: string;
      id_posyandu: string;
      nama: string;
      email: string;
      username: string;
      kontak: string | null;
      kedaluwarsa: string;
      nama_anak: string;
      nama_posyandu: string;
    }>(
      `SELECT u.id_undangan, u.id_anak, u.id_wali, u.id_posyandu, u.nama, u.email, u.username, u.kontak,
              u.kedaluwarsa::text AS kedaluwarsa, a.nama AS nama_anak, p.nama AS nama_posyandu
         FROM undangan_wali u
         JOIN anak a ON a.id_anak = u.id_anak
         JOIN posyandu p ON p.id_posyandu = u.id_posyandu
        WHERE u.token_hash = $1 AND u.dipakai = false AND u.dibatalkan_pada IS NULL
          AND u.kedaluwarsa > now()
        LIMIT 1`,
      [hashToken(token)],
    );
    return hasil.rows[0] ?? null;
  }

  async infoAktivasi(token: string) {
    const row = await this.cariUndanganWali(token);
    if (!row) throw new NotFoundException('Tautan aktivasi tidak valid atau sudah kedaluwarsa.');
    return {
      valid: true,
      jenis: 'wali',
      nama: row.nama,
      email: row.email,
      username: row.username,
      namaAnak: row.nama_anak,
      namaPosyandu: row.nama_posyandu,
      idAnak: row.id_anak,
      kedaluwarsa: row.kedaluwarsa,
    };
  }

  async aktivasiWali(dto: AktivasiDto) {
    const hash = await bcrypt.hash(dto.kataSandi, 10);
    const hasil = await this.db.transaction(async (client) => {
      const u = await client.query<{
        id_undangan: string;
        id_anak: string;
        id_wali: string;
        email: string;
      }>(
        `SELECT id_undangan, id_anak, id_wali, email
           FROM undangan_wali
          WHERE token_hash = $1 AND dipakai = false AND dibatalkan_pada IS NULL
            AND kedaluwarsa > now()
          FOR UPDATE`,
        [hashToken(dto.token)],
      );
      const row = u.rows[0];
      if (!row) throw new NotFoundException('Tautan aktivasi tidak valid atau sudah kedaluwarsa.');
      const pengguna = await client.query<{ status_akun: string }>(
        `SELECT status_akun FROM pengguna WHERE id_pengguna = $1 FOR UPDATE`,
        [row.id_wali],
      );
      if (pengguna.rows[0]?.status_akun === 'aktif') {
        throw new ConflictException('Akun wali sudah aktif. Silakan masuk.');
      }
      await client.query(
        `UPDATE pengguna
            SET kata_sandi_hash = $2, aktif = true, status_akun = 'aktif', gagal_login = 0,
                terkunci_sampai = NULL, token_version = token_version + 1
          WHERE id_pengguna = $1`,
        [row.id_wali, hash],
      );
      await client.query(`UPDATE undangan_wali SET dipakai = true WHERE id_undangan = $1`, [row.id_undangan]);
      await this.notifications.kirim(
        {
          idPengguna: row.id_wali,
          jenis: 'consent_request',
          judul: 'Permintaan persetujuan data',
          isi: 'Akun Anda sudah aktif. Mohon berikan persetujuan pengolahan data anak sebelum data pertumbuhan dapat diakses.',
          tautan: '/wali/consent',
          kunciDedupe: `consent_request:${row.id_anak}`,
        },
        client,
      );
      await this.audit.logInTransaction(client, {
        idPengguna: row.id_wali,
        aksi: 'aktivasi_wali',
        objek: 'undangan_wali',
        idObjek: row.id_undangan,
        detail: { idAnak: row.id_anak },
      });
      return row;
    });
    const login = await this.auth.login(hasil.email, dto.kataSandi);
    return { ok: true, idAnak: hasil.id_anak, ...login };
  }

  // ---------------------------------------------------------------------------
  // Panel Kader: Posyandu, ajakan Kader, permintaan tautan Konsulen
  // ---------------------------------------------------------------------------
  async panelKader(user: AuthUser) {
    if (!user.idPosyandu) {
      return {
        posyandu: null,
        menungguVerifikasi: true,
        kader: [],
        kaderMenunggu: [],
        ajakan: [],
        konsulen: [],
      };
    }
    const posyandu = await this.verifikasi.posyanduById(user.idPosyandu);
    const kader = await this.db.query<{
      id_pengguna: string;
      nama: string;
      email: string;
      username: string | null;
      nip: string | null;
      kontak: string | null;
      status: string;
    }>(
      `SELECT p.id_pengguna, p.nama, p.email, p.username, k.nip, k.kontak, k.status
         FROM kader k JOIN pengguna p ON p.id_pengguna = k.id_pengguna
        WHERE k.id_posyandu = $1 AND k.status = 'aktif'
        ORDER BY p.nama ASC`,
      [user.idPosyandu],
    );
    const kaderMenunggu = await this.db.query<{
      id_pengguna: string;
      nama: string;
      email: string;
      nik: string | null;
      nip: string | null;
      kontak: string | null;
      bukti: string | null;
      diajukan_pada: string;
    }>(
      `SELECT p.id_pengguna, p.nama, p.email, k.nik, k.nip, k.kontak, k.bukti,
              COALESCE(k.diputuskan_pada, k.diverifikasi_pada, now())::text AS diajukan_pada
         FROM kader k JOIN pengguna p ON p.id_pengguna = k.id_pengguna
        WHERE k.id_posyandu = $1 AND k.status = 'menunggu_verifikasi'
        ORDER BY p.nama ASC`,
      [user.idPosyandu],
    );
    const ajakan = await this.db.query<{
      id_ajakan: string;
      id_kader: string;
      nama: string;
      email: string;
      nip: string | null;
      kedaluwarsa: string;
      dibuat_pada: string;
    }>(
      `SELECT a.id_ajakan, a.id_kader, p.nama, p.email, k.nip,
              a.kedaluwarsa::text AS kedaluwarsa, a.dibuat_pada::text AS dibuat_pada
         FROM kader_ajakan a
         JOIN pengguna p ON p.id_pengguna = a.id_kader
         LEFT JOIN kader k ON k.id_pengguna = a.id_kader
        WHERE a.id_posyandu = $1 AND a.dipakai = false AND a.dibatalkan_pada IS NULL
        ORDER BY a.dibuat_pada DESC`,
      [user.idPosyandu],
    );
    const konsulen = await this.db.query<{
      id_konsulen: string;
      nama: string;
      email: string;
      nomor_sip: string | null;
      nomor_str: string | null;
      masa_berlaku_sip: string | null;
      spesialisasi: string | null;
      institusi: string | null;
      status: string;
      diajukan_pada: string;
      diputuskan_pada: string | null;
      alasan: string | null;
    }>(
      `SELECT kp.id_konsulen, p.nama, p.email, ks.nomor_sip, ks.nomor_str,
              ks.masa_berlaku_sip::text AS masa_berlaku_sip, ks.spesialisasi, ks.institusi,
              kp.status, kp.diajukan_pada::text AS diajukan_pada,
              kp.diputuskan_pada::text AS diputuskan_pada, kp.alasan
         FROM konsulen_posyandu kp
         JOIN konsulen ks ON ks.id_pengguna = kp.id_konsulen
         JOIN pengguna p ON p.id_pengguna = kp.id_konsulen
        WHERE kp.id_posyandu = $1
        ORDER BY CASE WHEN kp.status = 'menunggu' THEN 0 ELSE 1 END, kp.diajukan_pada DESC`,
      [user.idPosyandu],
    );
    return {
      posyandu,
      menungguVerifikasi: user.statusKader !== 'aktif',
      kader: kader.rows,
      kaderMenunggu: kaderMenunggu.rows.map((r) => ({
        id: r.id_pengguna,
        nama: r.nama,
        email: r.email,
        nik: r.nik,
        nip: r.nip,
        kontak: r.kontak,
        bukti: r.bukti,
        diajukanPada: r.diajukan_pada,
      })),
      ajakan: ajakan.rows.map((r) => ({
        id: r.id_ajakan,
        idKader: r.id_kader,
        nama: r.nama,
        email: r.email,
        nip: r.nip,
        kedaluwarsa: r.kedaluwarsa,
        dibuatPada: r.dibuat_pada,
      })),
      konsulen: konsulen.rows.map((r) => ({
        idKonsulen: r.id_konsulen,
        nama: r.nama,
        email: r.email,
        nomorSip: r.nomor_sip,
        nomorStr: r.nomor_str,
        masaBerlakuSip: r.masa_berlaku_sip,
        spesialisasi: r.spesialisasi,
        institusi: r.institusi,
        status: r.status,
        diajukanPada: r.diajukan_pada,
        diputuskanPada: r.diputuskan_pada,
        alasan: r.alasan,
      })),
    };
  }

  async undangKader(user: AuthUser, dto: AjakanKaderDto) {
    if (user.statusKader !== 'aktif' || !user.idPosyandu) {
      throw new ForbiddenException('Hanya Kader terverifikasi yang dapat mengirim ajakan.');
    }
    const email = dto.email.trim().toLowerCase();
    const hasil = await this.db.transaction(async (client) => {
      const target = await client.query<{
        id_pengguna: string;
        nama: string;
        email: string;
        status: string | null;
        id_posyandu: string | null;
      }>(
        `SELECT p.id_pengguna, p.nama, p.email, k.status, k.id_posyandu
           FROM pengguna p
           JOIN kader k ON k.id_pengguna = p.id_pengguna
          WHERE lower(p.email) = lower($1) AND p.peran = 'kader'
          LIMIT 1`,
        [email],
      );
      const k = target.rows[0];
      if (!k) {
        throw new NotFoundException(
          'Kader dengan email tersebut belum mendaftar. Minta calon Kader mendaftar lewat menu Daftar Kader terlebih dahulu.',
        );
      }
      if (k.status === 'aktif') {
        throw new ConflictException(
          k.id_posyandu === user.idPosyandu
            ? 'Kader tersebut sudah terverifikasi di Posyandu Anda.'
            : 'Kader tersebut sudah terverifikasi di Posyandu lain.',
        );
      }
      if (k.id_posyandu && k.id_posyandu !== user.idPosyandu) {
        throw new ConflictException(
          'Kader tersebut mendaftar untuk Posyandu lain. Hanya Kader Posyandu tujuan pendaftaran yang dapat mengirim ajakan.',
        );
      }
      await client.query(
        `UPDATE kader_ajakan SET dibatalkan_pada = now()
          WHERE id_kader = $1 AND dipakai = false AND dibatalkan_pada IS NULL`,
        [k.id_pengguna],
      );
      const token = buatTokenAcak();
      const ajakan = await client.query<{ id_ajakan: string; kedaluwarsa: string }>(
        `INSERT INTO kader_ajakan (id_posyandu, id_kader, token_hash, kedaluwarsa, dibuat_oleh)
         VALUES ($1, $2, $3, now() + ($4 || ' hours')::interval, $5)
         RETURNING id_ajakan, kedaluwarsa::text AS kedaluwarsa`,
        [user.idPosyandu, k.id_pengguna, hashToken(token), TTL_AJAKAN_JAM, user.id],
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'undang_kader',
        objek: 'kader_ajakan',
        idObjek: ajakan.rows[0].id_ajakan,
        detail: { idKader: k.id_pengguna, idPosyandu: user.idPosyandu },
      });
      return { idPengguna: k.id_pengguna, nama: k.nama, email: k.email, idAjakan: ajakan.rows[0].id_ajakan, kedaluwarsa: ajakan.rows[0].kedaluwarsa, token };
    });
    const tautan = `${frontendUrl()}/terima-ajakan?token=${hasil.token}`;
    await this.email.kirim({
      to: hasil.email,
      subject: `Nuids — Ajakan Kader di ${user.namaPosyandu ?? 'Posyandu'}`,
      text: `Halo ${hasil.nama}, Kader ${user.nama} mengajak Anda bergabung sebagai Kader di ${user.namaPosyandu ?? 'Posyandu'} (${user.namaPosyandu ?? ''}). Buka tautan berikut untuk menerima ajakan (berlaku ${TTL_AJAKAN_JAM} jam): ${tautan}`,
    });
    return {
      ok: true,
      id: hasil.idAjakan,
      idKader: hasil.idPengguna,
      nama: hasil.nama,
      email: hasil.email,
      kedaluwarsa: hasil.kedaluwarsa,
      tautanDemo: bolehTampilkanTautanDemo() ? tautan : undefined,
    };
  }

  async batalkanAjakan(user: AuthUser, idAjakan: string) {
    if (!user.idPosyandu) throw new ForbiddenException('Akun belum terhubung ke Posyandu.');
    const hasil = await this.db.query(
      `UPDATE kader_ajakan SET dibatalkan_pada = now()
        WHERE id_ajakan = $1 AND id_posyandu = $2 AND dipakai = false AND dibatalkan_pada IS NULL`,
      [idAjakan, user.idPosyandu],
    );
    if (hasil.rows.length === 0) throw new NotFoundException('Ajakan tidak ditemukan atau sudah dipakai.');
    await this.audit.log({ idPengguna: user.id, aksi: 'batalkan_ajakan_kader', objek: 'kader_ajakan', idObjek: idAjakan });
    return { ok: true };
  }

  async putusanTautanKonsulen(user: AuthUser, idKonsulen: string, dto: PutusanTautanDto) {
    if (user.statusKader !== 'aktif' || !user.idPosyandu) {
      throw new ForbiddenException('Hanya Kader terverifikasi yang dapat memutuskan tautan Konsulen.');
    }
    const setuju = dto.aksi === 'setujui';
    const alasan = dto.alasan?.trim() || null;
    const hasil = await this.db.transaction(async (client) => {
      const kp = await client.query<{ id_konsulen: string; nama_posyandu: string; nama_konsulen: string }>(
        `SELECT kp.id_konsulen, p.nama AS nama_posyandu, kp_k.nama AS nama_konsulen
           FROM konsulen_posyandu kp
           JOIN posyandu p ON p.id_posyandu = kp.id_posyandu
           JOIN pengguna kp_k ON kp_k.id_pengguna = kp.id_konsulen
          WHERE kp.id_konsulen = $1 AND kp.id_posyandu = $2 AND kp.status = 'menunggu'
          FOR UPDATE OF kp`,
        [idKonsulen, user.idPosyandu],
      );
      const row = kp.rows[0];
      if (!row) throw new NotFoundException('Permintaan tautan Konsulen tidak ditemukan atau sudah diputuskan.');
      await client.query(
        `UPDATE konsulen_posyandu
            SET status = $3, diputuskan_pada = now(), diputuskan_oleh = $4, alasan = $5
          WHERE id_konsulen = $1 AND id_posyandu = $2`,
        [idKonsulen, user.idPosyandu, setuju ? 'aktif' : 'ditolak', user.id, setuju ? null : alasan],
      );
      if (setuju) {
        await client.query(
          `UPDATE konsulen
              SET status = 'aktif',
                  id_posyandu = COALESCE(id_posyandu, $2),
                  diverifikasi_pada = COALESCE(diverifikasi_pada, now())
            WHERE id_pengguna = $1`,
          [idKonsulen, user.idPosyandu],
        );
        await client.query(`UPDATE pengguna SET status_akun = 'aktif' WHERE id_pengguna = $1`, [idKonsulen]);
      }
      await this.notifications.kirim(
        {
          idPengguna: idKonsulen,
          jenis: setuju ? 'tautan_konsulen_disetujui' : 'tautan_konsulen_ditolak',
          judul: setuju
            ? `Tautan Posyandu disetujui: ${row.nama_posyandu}`
            : `Permintaan tautan ditolak: ${row.nama_posyandu}`,
          isi: setuju
            ? `Kader ${user.nama} menyetujui tautan Anda ke ${row.nama_posyandu}. Anda kini dapat mengakses data Posyandu tersebut.`
            : `Kader ${user.nama} menolak permintaan tautan ke ${row.nama_posyandu}.${alasan ? ` Alasan: ${alasan}` : ''}`,
          tautan: '/konsulen/posyandu',
          kunciDedupe: `${setuju ? 'tautan_disetujui' : 'tautan_ditolak'}:${idKonsulen}:${user.idPosyandu}`,
        },
        client,
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: setuju ? 'setujui_tautan_konsulen' : 'tolak_tautan_konsulen',
        objek: 'konsulen_posyandu',
        idObjek: idKonsulen,
        detail: { idPosyandu: user.idPosyandu, alasan },
      });
      return row;
    });
    return { ok: true, idKonsulen, nama: hasil.nama_konsulen, status: setuju ? 'aktif' : 'ditolak' };
  }


  /** Kader memperbarui data deskriptif Posyandu (nama & kode wilayah tetap). */
  async ubahPosyandu(user: AuthUser, dto: UbahPosyanduDto) {
    if (user.statusKader !== 'aktif' || !user.idPosyandu) {
      throw new ForbiddenException('Hanya Kader terverifikasi yang dapat mengubah profil Posyandu.');
    }
    const kolom: string[] = [];
    const nilai: unknown[] = [];
    const isi = (namaKolom: string, nilaiBaru: string | undefined) => {
      if (nilaiBaru === undefined) return;
      const bersih = nilaiBaru.trim();
      kolom.push(`${namaKolom} = $${nilai.length + 2}`);
      nilai.push(bersih || null);
    };
    isi('alamat', dto.alamat);
    isi('kelurahan', dto.kelurahan);
    isi('kecamatan', dto.kecamatan);
    isi('kota', dto.kota);
    isi('puskesmas', dto.puskesmas);
    if (kolom.length === 0) {
      throw new BadRequestException('Tidak ada data Posyandu yang diubah.');
    }
    await this.db.query(
      `UPDATE posyandu SET ${kolom.join(', ')} WHERE id_posyandu = $1`,
      [user.idPosyandu, ...nilai],
    );
    await this.audit.log({
      idPengguna: user.id,
      aksi: 'ubah_posyandu',
      objek: 'posyandu',
      idObjek: user.idPosyandu,
      detail: { field: Object.keys(dto) },
    });
    return this.verifikasi.posyanduById(user.idPosyandu);
  }

  // ---------------------------------------------------------------------------
  // Panel Konsulen: hanya Posyandu yang sudah/pernah diajukan (bukan daftar semua Posyandu).
  // ---------------------------------------------------------------------------
  async panelKonsulen(user: AuthUser) {
    const konsulen = await this.verifikasi.konsulenById(user.id);
    const rows = await this.db.query<{
      id_posyandu: string;
      nama: string;
      alamat: string | null;
      kelurahan: string | null;
      kecamatan: string | null;
      kota: string | null;
      kode_wilayah: string | null;
      puskesmas: string | null;
      jumlah_kader: number;
      status_pengajuan: string | null;
      alasan: string | null;
      diajukan_pada: string | null;
      diputuskan_pada: string | null;
    }>(
      `SELECT p.id_posyandu, p.nama, p.alamat, p.kelurahan, p.kecamatan, p.kota, p.kode_wilayah, p.puskesmas,
              (SELECT COUNT(*)::int FROM kader k WHERE k.id_posyandu = p.id_posyandu AND k.status = 'aktif') AS jumlah_kader,
              kp.status AS status_pengajuan, kp.alasan,
              kp.diajukan_pada::text AS diajukan_pada, kp.diputuskan_pada::text AS diputuskan_pada
         FROM konsulen_posyandu kp
         JOIN posyandu p ON p.id_posyandu = kp.id_posyandu
        WHERE kp.id_konsulen = $1
        ORDER BY CASE kp.status WHEN 'aktif' THEN 0 WHEN 'menunggu' THEN 1 ELSE 2 END, p.nama ASC`,
      [user.id],
    );
    return {
      konsulen,
      posyandu: rows.rows.map((r) => ({
        id: r.id_posyandu,
        nama: r.nama,
        alamat: r.alamat,
        kelurahan: r.kelurahan,
        kecamatan: r.kecamatan,
        kota: r.kota,
        kodeWilayah: r.kode_wilayah,
        puskesmas: r.puskesmas,
        jumlahKader: r.jumlah_kader,
        statusPengajuan: r.status_pengajuan,
        alasan: r.alasan,
        diajukanPada: r.diajukan_pada,
        diputuskanPada: r.diputuskan_pada,
      })),
    };
  }

  async ajukanTautan(user: AuthUser, dto: TautanKonsulenDto) {
    const konsulen = await this.verifikasi.konsulenById(user.id);
    if (!konsulen) throw new NotFoundException('Profil Konsulen tidak ditemukan.');
    if (!konsulen.nomorSip || !konsulen.masaBerlakuSip || konsulen.masaBerlakuSip < todayString()) {
      throw new BadRequestException('Nomor SIP tidak valid atau masa berlakunya sudah berakhir.');
    }
    const kode = dto.kodePosyandu.trim();
    const hasil = await this.db.transaction(async (client) => {
      const pos = await client.query<{ id_posyandu: string; nama: string }>(
        `SELECT id_posyandu, nama FROM posyandu
          WHERE lower(COALESCE(kode_wilayah, '')) = lower($1)
          LIMIT 1`,
        [kode],
      );
      if (pos.rows.length === 0) {
        throw new NotFoundException(
          'Posyandu dengan kode tersebut tidak ditemukan. Periksa kembali kode wilayah dari Kader Posyandu.',
        );
      }
      const idPosyandu = pos.rows[0].id_posyandu;
      const kader = await client.query<{ id_pengguna: string }>(
        `SELECT k.id_pengguna FROM kader k JOIN pengguna p ON p.id_pengguna = k.id_pengguna
          WHERE k.id_posyandu = $1 AND k.status = 'aktif' AND p.aktif = true`,
        [idPosyandu],
      );
      if (kader.rows.length === 0) {
        throw new ConflictException('Posyandu tersebut belum memiliki Kader aktif yang dapat menyetujui tautan.');
      }
      const ada = await client.query<{ status: string }>(
        `SELECT status FROM konsulen_posyandu WHERE id_konsulen = $1 AND id_posyandu = $2 FOR UPDATE`,
        [user.id, idPosyandu],
      );
      const statusLama = ada.rows[0]?.status;
      if (statusLama === 'aktif') throw new ConflictException('Anda sudah terhubung ke Posyandu tersebut.');
      if (statusLama === 'menunggu') {
        throw new ConflictException('Permintaan tautan ke Posyandu tersebut masih menunggu persetujuan Kader.');
      }
      if (statusLama === 'ditolak') {
        await client.query(
          `UPDATE konsulen_posyandu
              SET status = 'menunggu', diajukan_pada = now(), diputuskan_pada = NULL,
                  diputuskan_oleh = NULL, alasan = NULL
            WHERE id_konsulen = $1 AND id_posyandu = $2`,
          [user.id, idPosyandu],
        );
      } else {
        await client.query(
          `INSERT INTO konsulen_posyandu (id_konsulen, id_posyandu, status) VALUES ($1, $2, 'menunggu')`,
          [user.id, idPosyandu],
        );
      }
      for (const k of kader.rows) {
        await this.notifications.kirim(
          {
            idPengguna: k.id_pengguna,
            jenis: 'tautan_konsulen',
            judul: 'Permintaan tautan Konsulen',
            isi: `${konsulen.nama} (${konsulen.spesialisasi ?? 'Konsulen'}, SIP ${konsulen.nomorSip}) mengajukan tautan ke ${pos.rows[0].nama}.`,
            tautan: '/kader/posyandu',
            kunciDedupe: `tautan_konsulen:${user.id}:${idPosyandu}:${k.id_pengguna}`,
          },
          client,
        );
      }
      await client.query(
        `UPDATE konsulen SET status = 'aktif' WHERE id_pengguna = $1 AND status = 'menunggu_verifikasi'
           AND masa_berlaku_sip IS NOT NULL AND masa_berlaku_sip >= CURRENT_DATE`,
        [user.id],
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'ajukan_tautan_konsulen',
        objek: 'konsulen_posyandu',
        idObjek: idPosyandu,
        detail: { idPosyandu },
      });
      return pos.rows[0];
    });
    return {
      ok: true,
      idPosyandu: hasil.id_posyandu,
      namaPosyandu: hasil.nama,
      pesan: `Permintaan tautan ke ${hasil.nama} terkirim. Menunggu persetujuan Kader Posyandu.`,
    };
  }

  // ---------------------------------------------------------------------------
  // Undangan wali: status, kirim ulang, batalkan
  // ---------------------------------------------------------------------------
  async undanganWaliTerkini(idAnak: string) {
    const hasil = await this.db.query<{
      id_undangan: string;
      email: string;
      username: string;
      nama: string;
      kontak: string | null;
      kedaluwarsa: string;
      dipakai: boolean;
      dibatalkan_pada: string | null;
      dibuat_pada: string;
      status_akun: string;
    }>(
      `SELECT u.id_undangan, u.email, u.username, u.nama, u.kontak, u.kedaluwarsa::text AS kedaluwarsa,
              u.dipakai, u.dibatalkan_pada::text AS dibatalkan_pada, u.dibuat_pada::text AS dibuat_pada,
              p.status_akun
         FROM undangan_wali u
         JOIN pengguna p ON p.id_pengguna = u.id_wali
        WHERE u.id_anak = $1
        ORDER BY u.dibuat_pada DESC
        LIMIT 1`,
      [idAnak],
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
    return {
      id: r.id_undangan,
      nama: r.nama,
      email: r.email,
      username: r.username,
      kontak: r.kontak,
      kedaluwarsa: r.kedaluwarsa,
      dibuatPada: r.dibuat_pada,
      status,
    };
  }

  async kirimUlangUndanganWali(user: AuthUser, idAnak: string) {
    const anak = await this.db.query<{
      id_anak: string;
      id_wali: string | null;
      id_posyandu: string;
      nama_anak: string;
      status_akun: string | null;
      nama_wali: string | null;
      email: string | null;
      username: string | null;
      kontak: string | null;
    }>(
      `SELECT a.id_anak, a.id_wali, a.id_posyandu, a.nama AS nama_anak,
              p.status_akun, w.nama AS nama_wali, p.email, p.username, ot.kontak
         FROM anak a
         LEFT JOIN pengguna w ON w.id_pengguna = a.id_wali
         LEFT JOIN pengguna p ON p.id_pengguna = a.id_wali
         LEFT JOIN orang_tua ot ON ot.id_pengguna = a.id_wali
        WHERE a.id_anak = $1 AND a.id_posyandu = $2`,
      [idAnak, user.idPosyandu],
    );
    const row = anak.rows[0];
    if (!row || !row.id_wali || !row.email || !row.username) {
      throw new NotFoundException('Data anak atau akun wali tidak ditemukan di Posyandu Anda.');
    }
    if (row.status_akun === 'aktif') {
      throw new ConflictException('Akun wali sudah aktif. Tidak perlu mengirim ulang undangan.');
    }
    const token = buatTokenAcak();
    const hasil = await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE undangan_wali SET dibatalkan_pada = now()
          WHERE id_anak = $1 AND dipakai = false AND dibatalkan_pada IS NULL`,
        [idAnak],
      );
      const baru = await client.query<{ id_undangan: string; kedaluwarsa: string }>(
        `INSERT INTO undangan_wali
           (id_anak, id_wali, id_posyandu, nama, email, username, kontak, token_hash, kedaluwarsa, dibuat_oleh)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + ($9 || ' hours')::interval, $10)
         RETURNING id_undangan, kedaluwarsa::text AS kedaluwarsa`,
        [
          idAnak,
          row.id_wali,
          row.id_posyandu,
          row.nama_wali,
          row.email,
          row.username,
          row.kontak,
          hashToken(token),
          TTL_UNDANGAN_WALI_JAM,
          user.id,
        ],
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'kirim_ulang_undangan_wali',
        objek: 'undangan_wali',
        idObjek: baru.rows[0].id_undangan,
        detail: { idAnak },
      });
      return baru.rows[0];
    });
    const tautan = `${frontendUrl()}/aktivasi?token=${token}`;
    await this.email.kirim({
      to: row.email,
      subject: `Nuids — Undangan aktivasi wali untuk ${row.nama_anak}`,
      text: `Halo ${row.nama_wali}, Kader ${user.nama} mengundang Anda untuk mengaktifkan akun Nuids (username ${row.username}) dan memberikan persetujuan pengolahan data ${row.nama_anak}. Atur kata sandi Anda melalui: ${tautan} (berlaku ${TTL_UNDANGAN_WALI_JAM} jam).`,
    });
    return {
      ok: true,
      id: hasil.id_undangan,
      kedaluwarsa: hasil.kedaluwarsa,
      tautanDemo: bolehTampilkanTautanDemo() ? tautan : undefined,
    };
  }

  async batalkanUndanganWali(user: AuthUser, idAnak: string) {
    const cek = await this.db.query(
      `SELECT 1 FROM anak WHERE id_anak = $1 AND id_posyandu = $2`,
      [idAnak, user.idPosyandu],
    );
    if (cek.rows.length === 0) throw new NotFoundException('Data anak tidak ditemukan di Posyandu Anda.');
    await this.db.query(
      `UPDATE undangan_wali SET dibatalkan_pada = now()
        WHERE id_anak = $1 AND dipakai = false AND dibatalkan_pada IS NULL`,
      [idAnak],
    );
    await this.audit.log({ idPengguna: user.id, aksi: 'batalkan_undangan_wali', objek: 'anak', idObjek: idAnak });
    return { ok: true };
  }
}

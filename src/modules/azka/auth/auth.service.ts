import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseService } from '../../../core/database/database.service';
import { AuditService } from '../../../core/audit/audit.service';
import { EmailService } from '../../../core/email/email.service';
import type { AuthUser, JwtPayload, Peran } from '../../../core/auth/auth.types';
import type { UbahKataSandiDto, UbahProfilDto } from './dto/akun.dto';

const BATAS_GAGAL = 5;
const DURASI_KUNCI_MENIT = 15;

interface BarisPengguna {
  id_pengguna: string;
  nama: string;
  email: string;
  username: string | null;
  kata_sandi_hash: string | null;
  peran: Peran;
  aktif: boolean;
  status_akun: string;
  token_version: number;
  gagal_login: number;
  terkunci_sampai: Date | null;
  id_posyandu: string | null;
  nama_posyandu: string | null;
  nomor_sip: string | null;
  nip: string | null;
  kontak: string | null;
  status_kader: string | null;
  status_konsulen: string | null;
  masa_berlaku_sip: string | null;
  institusi: string | null;
  spesialisasi: string | null;
}

export interface UserPublik {
  id: string;
  email: string;
  nama: string;
  username: string | null;
  peran: Peran;
  idPosyandu: string | null;
  namaPosyandu: string | null;
  nomorSip: string | null;
  nip: string | null;
  kontak: string | null;
  statusKader: string | null;
  statusKonsulen: string | null;
  masaBerlakuSip: string | null;
  institusi: string | null;
  spesialisasi: string | null;
}

const SQL_PENGGUNA = `
  SELECT p.id_pengguna, p.nama, p.email, p.username, p.kata_sandi_hash, p.peran, p.aktif,
         p.status_akun, p.token_version, p.gagal_login, p.terkunci_sampai,
         COALESCE(k.id_posyandu, ks.id_posyandu, kp.id_posyandu) AS id_posyandu,
         pos.nama AS nama_posyandu,
         ks.nomor_sip, k.nip,
         COALESCE(k.kontak, ks.kontak, ot.kontak) AS kontak,
         k.status AS status_kader, ks.status AS status_konsulen,
         ks.masa_berlaku_sip::text AS masa_berlaku_sip, ks.institusi, ks.spesialisasi
    FROM pengguna p
    LEFT JOIN kader k ON k.id_pengguna = p.id_pengguna
    LEFT JOIN konsulen ks ON ks.id_pengguna = p.id_pengguna
    LEFT JOIN orang_tua ot ON ot.id_pengguna = p.id_pengguna
    LEFT JOIN LATERAL (
      SELECT kp.id_posyandu
        FROM konsulen_posyandu kp
       WHERE kp.id_konsulen = p.id_pengguna AND kp.status = 'aktif'
       ORDER BY kp.diputuskan_pada DESC NULLS LAST, kp.diajukan_pada DESC
       LIMIT 1
    ) kp ON true
    LEFT JOIN posyandu pos ON pos.id_posyandu = COALESCE(k.id_posyandu, ks.id_posyandu, kp.id_posyandu)
`;

function petakanProfil(p: BarisPengguna): UserPublik {
  return {
    id: p.id_pengguna,
    email: p.email,
    nama: p.nama,
    username: p.username,
    peran: p.peran,
    idPosyandu: p.id_posyandu,
    namaPosyandu: p.nama_posyandu,
    nomorSip: p.nomor_sip,
    nip: p.nip,
    kontak: p.kontak,
    statusKader: p.status_kader,
    statusKonsulen: p.status_konsulen,
    masaBerlakuSip: p.masa_berlaku_sip,
    institusi: p.institusi,
    spesialisasi: p.spesialisasi,
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
  ) {}

  async login(identitas: string, password: string) {
    const kunci = identitas.trim();
    const hasil = await this.db.query<BarisPengguna>(
      `${SQL_PENGGUNA}
        WHERE lower(p.email) = lower($1)
           OR lower(p.username) = lower($1)
           OR k.nip = $1
        ORDER BY CASE WHEN lower(p.email) = lower($1) THEN 0 ELSE 1 END
        LIMIT 1`,
      [kunci],
    );
    const pengguna = hasil.rows[0];

    if (!pengguna) {
      await this.audit.log({
        idPengguna: null,
        aksi: 'login_gagal',
        objek: 'pengguna',
        detail: { identitas: kunci.toLowerCase(), alasan: 'akun_tidak_ditemukan' },
      });
      throw new UnauthorizedException('Email atau kata sandi tidak cocok.');
    }

    if (pengguna.status_akun === 'menunggu_aktivasi') {
      throw new UnauthorizedException(
        'Akun belum diaktivasi. Buka tautan aktivasi yang dikirim ke email Anda, atau hubungi Kader Posyandu.',
      );
    }
    if (pengguna.status_akun === 'ditolak') {
      await this.audit.log({
        idPengguna: pengguna.id_pengguna,
        aksi: 'login_gagal',
        objek: 'pengguna',
        idObjek: pengguna.id_pengguna,
        detail: { alasan: 'pendaftaran_ditolak' },
      });
      throw new UnauthorizedException('Pendaftaran akun Anda ditolak. Hubungi Kader Posyandu.');
    }

    if (pengguna.terkunci_sampai && new Date(pengguna.terkunci_sampai).getTime() > Date.now()) {
      const sisaMenit = Math.ceil((new Date(pengguna.terkunci_sampai).getTime() - Date.now()) / 60000);
      throw new UnauthorizedException(
        `Terlalu banyak percobaan masuk. Akun dikunci sementara. Coba lagi dalam ${sisaMenit} menit.`,
      );
    }

    const cocok = pengguna.kata_sandi_hash
      ? await bcrypt.compare(password, pengguna.kata_sandi_hash)
      : false;
    if (!cocok) {
      const gagalBaru = pengguna.gagal_login + 1;
      if (gagalBaru >= BATAS_GAGAL) {
        await this.db.query(
          `UPDATE pengguna
              SET gagal_login = 0,
                  terkunci_sampai = now() + ($2 || ' minutes')::interval
            WHERE id_pengguna = $1`,
          [pengguna.id_pengguna, DURASI_KUNCI_MENIT],
        );
        await this.audit.log({
          idPengguna: pengguna.id_pengguna,
          aksi: 'login_terkunci',
          objek: 'pengguna',
          idObjek: pengguna.id_pengguna,
        });
        throw new UnauthorizedException(
          `Terlalu banyak percobaan masuk. Akun dikunci sementara. Coba lagi dalam ${DURASI_KUNCI_MENIT} menit.`,
        );
      }
      await this.db.query(`UPDATE pengguna SET gagal_login = $2 WHERE id_pengguna = $1`, [
        pengguna.id_pengguna,
        gagalBaru,
      ]);
      await this.audit.log({
        idPengguna: pengguna.id_pengguna,
        aksi: 'login_gagal',
        objek: 'pengguna',
        idObjek: pengguna.id_pengguna,
        detail: { percobaan: gagalBaru },
      });
      throw new UnauthorizedException('Email atau kata sandi tidak cocok.');
    }

    if (!pengguna.aktif) {
      throw new UnauthorizedException('Akun tidak aktif. Hubungi Kader Posyandu atau selesaikan aktivasi.');
    }

    await this.db.query(
      `UPDATE pengguna SET gagal_login = 0, terkunci_sampai = NULL WHERE id_pengguna = $1`,
      [pengguna.id_pengguna],
    );

    const user = petakanProfil(pengguna);
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      nama: user.nama,
      peran: user.peran,
      idPosyandu: user.idPosyandu,
      namaPosyandu: user.namaPosyandu,
      nomorSip: user.nomorSip,
      nip: user.nip,
      ver: pengguna.token_version,
    };
    const accessToken = await this.jwt.signAsync(payload);

    await this.audit.log({
      idPengguna: user.id,
      aksi: 'login_berhasil',
      objek: 'pengguna',
      idObjek: user.id,
      detail: { peran: user.peran },
    });

    return { accessToken, user: { ...user, statusAkun: pengguna.status_akun } };
  }

  /** Data sesi untuk endpoint /auth/me (dibaca ulang dari basis data). */
  async profil(user: AuthUser) {
    const hasil = await this.db.query<BarisPengguna>(
      `${SQL_PENGGUNA} WHERE p.id_pengguna = $1`,
      [user.id],
    );
    const pengguna = hasil.rows[0];
    if (!pengguna || !pengguna.aktif) {
      throw new UnauthorizedException('Akun tidak lagi aktif.');
    }
    return { ...petakanProfil(pengguna), statusAkun: pengguna.status_akun };
  }


  /** Ubah nama / nomor HP akun yang sedang masuk. */
  async ubahProfil(user: AuthUser, dto: UbahProfilDto) {
    const nama = dto.nama?.trim();
    const kontak = dto.kontak?.trim();
    if (nama !== undefined && nama.length < 2) {
      throw new BadRequestException('Nama minimal 2 karakter.');
    }
    await this.db.query(
      `UPDATE pengguna SET nama = COALESCE($2, nama) WHERE id_pengguna = $1`,
      [user.id, nama ?? null],
    );
    if (kontak !== undefined) {
      if (user.peran === 'kader') {
        await this.db.query(`UPDATE kader SET kontak = $2 WHERE id_pengguna = $1`, [user.id, kontak]);
      } else if (user.peran === 'konsulen') {
        await this.db.query(`UPDATE konsulen SET kontak = $2 WHERE id_pengguna = $1`, [user.id, kontak]);
      } else {
        await this.db.query(`UPDATE orang_tua SET kontak = $2 WHERE id_pengguna = $1`, [user.id, kontak]);
      }
      await this.db.query(`UPDATE pengguna SET kontak = $2 WHERE id_pengguna = $1`, [user.id, kontak]);
    }
    await this.audit.log({
      idPengguna: user.id,
      aksi: 'ubah_profil',
      objek: 'pengguna',
      idObjek: user.id,
      detail: { field: Object.keys(dto) },
    });
    return this.profil(user);
  }

  /** Ganti kata sandi sendiri; sesi lama dicabut dan sesi ini mendapat token baru. */
  async ubahKataSandi(user: AuthUser, dto: UbahKataSandiDto) {
    const hasil = await this.db.query<{
      kata_sandi_hash: string | null;
      token_version: number;
    }>(
      `SELECT kata_sandi_hash, token_version FROM pengguna WHERE id_pengguna = $1`,
      [user.id],
    );
    const row = hasil.rows[0];
    if (!row) throw new UnauthorizedException('Sesi tidak valid. Silakan masuk kembali.');
    const cocok = row.kata_sandi_hash ? await bcrypt.compare(dto.kataSandiLama, row.kata_sandi_hash) : false;
    if (!cocok) throw new BadRequestException('Kata sandi lama tidak cocok.');
    if (dto.kataSandiLama === dto.kataSandiBaru) {
      throw new BadRequestException('Kata sandi baru harus berbeda dari kata sandi lama.');
    }
    const hash = await bcrypt.hash(dto.kataSandiBaru, 10);
    await this.db.query(
      `UPDATE pengguna SET kata_sandi_hash = $2, gagal_login = 0, terkunci_sampai = NULL,
              token_version = token_version + 1
        WHERE id_pengguna = $1`,
      [user.id, hash],
    );
    await this.audit.log({
      idPengguna: user.id,
      aksi: 'ubah_kata_sandi',
      objek: 'pengguna',
      idObjek: user.id,
    });
    const profil = await this.profil(user);
    const payload: JwtPayload = {
      sub: profil.id,
      email: profil.email,
      nama: profil.nama,
      peran: profil.peran,
      idPosyandu: profil.idPosyandu,
      namaPosyandu: profil.namaPosyandu,
      nomorSip: profil.nomorSip,
      nip: profil.nip,
      ver: row.token_version + 1,
    };
    const accessToken = await this.jwt.signAsync(payload);
    return { ok: true, accessToken, user: profil };
  }

  /** Cabut seluruh sesi pengguna (token versi dinaikkan → token lama ditolak guard). */
  async logout(user: AuthUser) {
    await this.db.query(`UPDATE pengguna SET token_version = token_version + 1 WHERE id_pengguna = $1`, [
      user.id,
    ]);
    await this.audit.log({
      idPengguna: user.id,
      aksi: 'logout',
      objek: 'pengguna',
      idObjek: user.id,
    });
    return { ok: true };
  }

  /** Minta tautan reset kata sandi. Selalu balas ok agar akun tidak bocor. */
  async lupaKataSandi(identitas: string) {
    const kunci = identitas.trim();
    const hasil = await this.db.query<BarisPengguna>(
      `${SQL_PENGGUNA}
        WHERE p.aktif = true AND p.status_akun = 'aktif'
          AND (lower(p.email) = lower($1)
               OR lower(p.username) = lower($1)
               OR k.nip = $1
               OR EXISTS (
                 SELECT 1 FROM orang_tua ot
                  WHERE ot.id_pengguna = p.id_pengguna AND ot.kontak = $1
               ))
        LIMIT 1`,
      [kunci],
    );
    const pengguna = hasil.rows[0];
    if (!pengguna) {
      return { ok: true };
    }

    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await this.db.query(
      `UPDATE tindakan_pengguna SET dipakai = true
        WHERE id_pengguna = $1 AND jenis = 'reset_kata_sandi' AND dipakai = false`,
      [pengguna.id_pengguna],
    );
    await this.db.query(
      `INSERT INTO tindakan_pengguna (id_pengguna, jenis, token_hash, kedaluwarsa)
       VALUES ($1, 'reset_kata_sandi', $2, now() + interval '15 minutes')`,
      [pengguna.id_pengguna, tokenHash],
    );
    const tautan = `${process.env.FRONTEND_URL ?? 'http://localhost:5173'}/reset-kata-sandi?token=${token}`;
    await this.email.kirim({
      to: pengguna.email,
      subject: 'Nuids — Tautan reset kata sandi',
      text: `Halo ${pengguna.nama}, gunakan tautan berikut untuk membuat kata sandi baru (berlaku 15 menit): ${tautan}`,
    });
    await this.audit.log({
      idPengguna: pengguna.id_pengguna,
      aksi: 'minta_reset_kata_sandi',
      objek: 'pengguna',
      idObjek: pengguna.id_pengguna,
    });
    if (process.env.ALLOW_DEV_RESET_TOKEN === 'true') {
      return { ok: true, tokenDemo: token };
    }
    return { ok: true };
  }

  /** Selesaikan reset kata sandi dengan token sekali pakai. */
  async resetKataSandi(token: string, kataSandiBaru: string) {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const hasil = await this.db.query<{ id_reset: string; id_pengguna: string }>(
      `SELECT id_tindakan AS id_reset, id_pengguna FROM tindakan_pengguna
        WHERE token_hash = $1 AND jenis = 'reset_kata_sandi' AND dipakai = false AND kedaluwarsa > now()
        LIMIT 1`,
      [tokenHash],
    );
    const row = hasil.rows[0];
    if (!row) {
      throw new UnauthorizedException('Tautan pemulihan tidak valid atau sudah kedaluwarsa.');
    }
    const hash = await bcrypt.hash(kataSandiBaru, 10);
    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE pengguna SET kata_sandi_hash = $2, gagal_login = 0, terkunci_sampai = NULL,
                token_version = token_version + 1
          WHERE id_pengguna = $1`,
        [row.id_pengguna, hash],
      );
      await client.query(`UPDATE tindakan_pengguna SET dipakai = true WHERE id_tindakan = $1`, [row.id_reset]);
      await this.audit.logInTransaction(client, {
        idPengguna: row.id_pengguna,
        aksi: 'reset_kata_sandi',
        objek: 'pengguna',
        idObjek: row.id_pengguna,
      });
    });
    return { ok: true };
  }

  /** Profil publik untuk dipakai layanan lain (mis. dokumen rujukan). */
  async emailPengguna(idPengguna: string): Promise<string | null> {
    const hasil = await this.db.query<{ email: string }>(
      `SELECT email FROM pengguna WHERE id_pengguna = $1`,
      [idPengguna],
    );
    return hasil.rows[0]?.email ?? null;
  }
}


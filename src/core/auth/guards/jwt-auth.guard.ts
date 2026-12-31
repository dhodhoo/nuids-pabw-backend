import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { DatabaseService } from '../../database/database.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import type { AuthUser, JwtPayload } from '../auth.types';

interface BarisSesi {
  id_pengguna: string;
  nama: string;
  email: string;
  username: string | null;
  kontak: string | null;
  peran: AuthUser['peran'];
  aktif: boolean;
  token_version: number;
  id_posyandu_kader: string | null;
  id_posyandu_konsulen: string | null;
  status_kader: string | null;
  status_konsulen: string | null;
  nip: string | null;
  nomor_sip: string | null;
  masa_berlaku_sip: string | null;
  institusi: string | null;
  spesialisasi: string | null;
  nama_posyandu: string | null;
}

// Guard global: setiap endpoint wajib token JWT kecuali ditandai @Public().
// Selain memverifikasi tanda tangan token, guard membaca status akun dan versi token
// dari basis data sehingga logout / penonaktifan akun langsung mencabut sesi.
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly db: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const header: string | undefined = request.headers?.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException('Sesi tidak ditemukan. Silakan masuk kembali.');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(header.slice(7));
    } catch {
      throw new UnauthorizedException('Sesi tidak valid atau sudah kedaluwarsa.');
    }

    const hasil = await this.db.query<BarisSesi>(
      `SELECT p.id_pengguna, p.nama, p.email, p.username, p.kontak, p.peran, p.aktif, p.token_version,
              k.id_posyandu AS id_posyandu_kader, k.status AS status_kader, k.nip,
              ks.status AS status_konsulen, ks.nomor_sip,
              ks.masa_berlaku_sip::text AS masa_berlaku_sip, ks.institusi, ks.spesialisasi,
              COALESCE(ks.id_posyandu, kp.id_posyandu) AS id_posyandu_konsulen,
              pos.nama AS nama_posyandu
         FROM pengguna p
         LEFT JOIN kader k ON k.id_pengguna = p.id_pengguna
         LEFT JOIN konsulen ks ON ks.id_pengguna = p.id_pengguna
         LEFT JOIN LATERAL (
           SELECT kp.id_posyandu
             FROM konsulen_posyandu kp
            WHERE kp.id_konsulen = p.id_pengguna AND kp.status = 'aktif'
            ORDER BY kp.diputuskan_pada DESC NULLS LAST, kp.diajukan_pada DESC
            LIMIT 1
         ) kp ON true
         LEFT JOIN posyandu pos ON pos.id_posyandu = COALESCE(k.id_posyandu, ks.id_posyandu, kp.id_posyandu)
        WHERE p.id_pengguna = $1`,
      [payload.sub],
    );
    const baris = hasil.rows[0];
    if (!baris || !baris.aktif || baris.token_version !== (payload.ver ?? 0)) {
      throw new UnauthorizedException('Sesi tidak berlaku lagi. Silakan masuk kembali.');
    }

    const idPosyandu =
      baris.peran === 'kader'
        ? baris.id_posyandu_kader
        : baris.peran === 'konsulen'
          ? baris.id_posyandu_konsulen
          : null;
    const user: AuthUser = {
      id: baris.id_pengguna,
      email: baris.email,
      nama: baris.nama,
      peran: baris.peran,
      idPosyandu,
      namaPosyandu: baris.nama_posyandu,
      nomorSip: baris.nomor_sip,
      nip: baris.nip,
      username: baris.username,
      kontak: baris.kontak,
      statusKader: baris.status_kader,
      statusKonsulen: baris.status_konsulen,
      masaBerlakuSip: baris.masa_berlaku_sip,
      institusi: baris.institusi,
      spesialisasi: baris.spesialisasi,
    };
    request.user = user;

    // Akun yang belum terverifikasi hanya boleh mengakses panel pendaftaran
    // (undang Kader lain / ajukan tautan Posyandu) dan notifikasi.
    const path = (request.originalUrl ?? request.url ?? '').split('?')[0];
    const jalurUmum =
      path.startsWith('/api/auth') || path.startsWith('/api/pendaftaran') ||
      path.startsWith('/api/notifikasi') || path.startsWith('/api/health');
    if (user.peran === 'kader' && user.statusKader !== 'aktif') {
      if (!jalurUmum && !path.startsWith('/api/kader/posyandu')) {
        throw new ForbiddenException('Akun Kader masih menunggu verifikasi Posyandu.');
      }
    }
    if (user.peran === 'konsulen') {
      const konsulenAktif = user.statusKonsulen === 'aktif' && Boolean(user.idPosyandu);
      if (!konsulenAktif && !jalurUmum && !path.startsWith('/api/konsulen/posyandu')) {
        throw new ForbiddenException('Akun Konsulen belum terhubung ke Posyandu aktif.');
      }
    }
    return true;
  }
}

import { Type } from 'class-transformer';
import {
  Equals,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const POLA_USERNAME = /^[a-zA-Z0-9._-]{3,30}$/;
const POLA_KONTAK = /^[+0-9][0-9\s-]{7,19}$/;
const POLA_SANDI = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;

export class PosyanduKlaimDto {
  @IsOptional()
  @IsUUID('4', { message: 'Pilih Posyandu yang akan diklaim.' })
  idPosyandu?: string;

  @ValidateIf((o: PosyanduKlaimDto) => !o.idPosyandu)
  @IsString()
  @MinLength(3, { message: 'Nama Posyandu minimal 3 karakter.' })
  @MaxLength(120)
  nama?: string;

  @ValidateIf((o: PosyanduKlaimDto) => !o.idPosyandu)
  @Matches(/^\d{10}$/, { message: 'Kode wilayah desa/kelurahan harus 10 digit angka.' })
  kodeWilayah?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  alamat?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  kelurahan?: string;

  @ValidateIf((o: PosyanduKlaimDto) => !o.idPosyandu)
  @IsString()
  @MinLength(2, { message: 'Kecamatan wajib diisi.' })
  @MaxLength(120)
  kecamatan?: string;

  @ValidateIf((o: PosyanduKlaimDto) => !o.idPosyandu)
  @IsString()
  @MinLength(2, { message: 'Kota/kabupaten wajib diisi.' })
  @MaxLength(120)
  kota?: string;

  @ValidateIf((o: PosyanduKlaimDto) => !o.idPosyandu)
  @IsString()
  @MinLength(3, { message: 'Nama Puskesmas pembina wajib diisi.' })
  @MaxLength(160)
  puskesmas?: string;
}

export class DaftarKaderDto {
  @IsString()
  @MinLength(2, { message: 'Nama lengkap minimal 2 karakter.' })
  @MaxLength(120)
  nama: string;

  @IsEmail({}, { message: 'Format email tidak valid.' })
  email: string;

  @Matches(POLA_USERNAME, {
    message: 'Nama pengguna 3–30 karakter (huruf, angka, titik, garis bawah, tanda hubung).',
  })
  username: string;

  @IsString()
  @MinLength(8, { message: 'Kata sandi minimal 8 karakter.' })
  @Matches(POLA_SANDI, { message: 'Kata sandi harus memuat huruf dan angka.' })
  kataSandi: string;

  @Matches(/^\d{16}$/, { message: 'NIK harus 16 digit angka.' })
  nik: string;

  @Matches(/^\d{18}$/, { message: 'NIP harus 18 digit angka.' })
  nip: string;

  @Matches(POLA_KONTAK, { message: 'Nomor HP tidak valid.' })
  kontak: string;

  @IsString()
  @MinLength(3, { message: 'Nomor SK/surat tugas Kader wajib diisi.' })
  @MaxLength(160)
  bukti: string;

  @IsIn(['klaim', 'gabung'], { message: 'Pilih klaim Posyandu baru atau ajukan gabung.' })
  mode: 'klaim' | 'gabung';

  @ValidateIf((o: DaftarKaderDto) => o.mode === 'gabung')
  @IsUUID('4', { message: 'Pilih Posyandu yang sudah terdaftar.' })
  idPosyanduGabung?: string;

  @ValidateIf((o: DaftarKaderDto) => o.mode === 'klaim')
  @ValidateNested()
  @Type(() => PosyanduKlaimDto)
  posyandu?: PosyanduKlaimDto;

  @Equals(true, { message: 'Centang pernyataan bahwa data yang diisi benar.' })
  pernyataan: boolean;
}

export class DaftarKonsulenDto {
  @IsString()
  @MinLength(2, { message: 'Nama lengkap minimal 2 karakter.' })
  @MaxLength(120)
  nama: string;

  @IsEmail({}, { message: 'Format email tidak valid.' })
  email: string;

  @Matches(POLA_USERNAME, {
    message: 'Nama pengguna 3–30 karakter (huruf, angka, titik, garis bawah, tanda hubung).',
  })
  username: string;

  @IsString()
  @MinLength(8, { message: 'Kata sandi minimal 8 karakter.' })
  @Matches(POLA_SANDI, { message: 'Kata sandi harus memuat huruf dan angka.' })
  kataSandi: string;

  @Matches(POLA_KONTAK, { message: 'Nomor HP tidak valid.' })
  kontak: string;

  @IsOptional()
  @Matches(/^\d{16}$/, { message: 'NIK harus 16 digit angka.' })
  nik?: string;

  @IsString()
  @MinLength(4, { message: 'Nomor SIP wajib diisi.' })
  @MaxLength(40)
  nomorSip: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  nomorStr?: string;

  @IsString()
  @MinLength(4, { message: 'Masa berlaku SIP wajib diisi (YYYY-MM-DD).' })
  masaBerlakuSip: string;

  @IsString()
  @MinLength(3, { message: 'Spesialisasi wajib diisi.' })
  @MaxLength(120)
  spesialisasi: string;

  @IsString()
  @MinLength(3, { message: 'Institusi wajib diisi.' })
  @MaxLength(160)
  institusi: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  bukti?: string;

  @Equals(true, { message: 'Centang pernyataan bahwa data yang diisi benar.' })
  pernyataan: boolean;
}

export class TerimaAjakanDto {
  @IsString()
  @MinLength(10, { message: 'Token ajakan tidak valid.' })
  token: string;
}

export class AktivasiDto {
  @IsString()
  @MinLength(10, { message: 'Token aktivasi tidak valid.' })
  token: string;

  @IsString()
  @MinLength(8, { message: 'Kata sandi minimal 8 karakter.' })
  @Matches(POLA_SANDI, { message: 'Kata sandi harus memuat huruf dan angka.' })
  kataSandi: string;
}

export class AjakanKaderDto {
  @IsEmail({}, { message: 'Format email Kader tidak valid.' })
  email: string;
}

export class TautanKonsulenDto {
  @IsString({ message: 'Kode Posyandu wajib diisi.' })
  @MinLength(4, { message: 'Kode Posyandu minimal 4 karakter.' })
  @MaxLength(50, { message: 'Kode Posyandu maksimal 50 karakter.' })
  kodePosyandu: string;
}

export class PutusanTautanDto {
  @IsIn(['setujui', 'tolak'], { message: 'Aksi harus setujui atau tolak.' })
  aksi: 'setujui' | 'tolak';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  alasan?: string;
}


export class UbahPosyanduDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  alamat?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  kelurahan?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  kecamatan?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  kota?: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  puskesmas?: string;
}

import { Type } from 'class-transformer';
import {
  IsEmail,
  Matches,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class WaliInputDto {
  // 'baru' membuat akun wali + email aktivasi; 'ada' menautkan akun wali yang sudah aktif.
  @IsOptional()
  @IsIn(['baru', 'ada'], { message: 'Mode wali harus baru atau ada.' })
  mode?: 'baru' | 'ada';

  @IsOptional()
  @IsUUID('4', { message: 'ID wali tidak valid.' })
  idWali?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  nama?: string;

  @IsOptional()
  @Matches(/^[a-zA-Z0-9._-]{3,30}$/, {
    message: 'Nama pengguna wali 3–30 karakter (huruf, angka, titik, garis bawah, tanda hubung).',
  })
  username?: string;

  @IsEmail({}, { message: 'Format email wali tidak valid.' })
  email: string;

  @IsOptional()
  @Matches(/^[+0-9][0-9\s-]{7,19}$/, { message: 'Nomor HP wali tidak valid.' })
  kontak?: string;
}

export class TambahAnakDto {
  @IsString()
  @MinLength(2, { message: 'Nama anak minimal 2 karakter.' })
  @MaxLength(120)
  nama: string;

  @IsString()
  @MinLength(16, { message: 'NIK anak harus 16 digit.' })
  @MaxLength(16, { message: 'NIK anak harus 16 digit.' })
  nik: string;

  @IsString()
  tanggalLahir: string;

  @IsIn(['L', 'P'], { message: 'Jenis kelamin harus L atau P.' })
  jenisKelamin: 'L' | 'P';

  @IsOptional()
  @IsString()
  @MaxLength(120)
  namaIbu?: string;

  @ValidateNested()
  @Type(() => WaliInputDto)
  wali: WaliInputDto;
}

export class UbahAnakDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nama?: string;

  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(16)
  nik?: string;

  @IsOptional()
  @IsString()
  tanggalLahir?: string;

  @IsOptional()
  @IsIn(['L', 'P'])
  jenisKelamin?: 'L' | 'P';

  @IsOptional()
  @IsString()
  @MaxLength(120)
  namaIbu?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  alergi?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  preferensi?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Anggaran harian harus berupa angka.' })
  @Min(0, { message: 'Anggaran harian minimal 0.' })
  @Max(1_000_000, { message: 'Anggaran harian terlalu besar.' })
  anggaranHarian?: number;

  @IsOptional()
  @IsUUID('4', { message: 'ID wali tidak valid.' })
  waliId?: string;
}

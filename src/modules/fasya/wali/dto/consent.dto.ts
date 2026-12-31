import { IsArray, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class AksiConsentDto {
  @IsIn(['setuju', 'cabut', 'ajukan_hapus', 'batalkan_hapus'], {
    message: 'Aksi consent tidak dikenal.',
  })
  aksi: 'setuju' | 'cabut' | 'ajukan_hapus' | 'batalkan_hapus';

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Keterangan maksimal 500 karakter.' })
  alasan?: string;

  /** Kode lingkup yang disetujui saat aksi `setuju` (kosong = semua lingkup). */
  @IsOptional()
  @IsArray({ message: 'Lingkup consent harus berupa daftar.' })
  @IsString({ each: true })
  lingkup?: string[];
}

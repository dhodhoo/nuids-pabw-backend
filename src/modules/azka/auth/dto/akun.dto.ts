import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const POLA_KONTAK = /^[+0-9][0-9\s-]{7,19}$/;

export class UbahProfilDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Nama minimal 2 karakter.' })
  @MaxLength(120)
  nama?: string;

  @IsOptional()
  @Matches(POLA_KONTAK, { message: 'Nomor HP tidak valid.' })
  kontak?: string;
}

export class UbahKataSandiDto {
  @IsString()
  @MinLength(1, { message: 'Kata sandi lama wajib diisi.' })
  kataSandiLama: string;

  @IsString()
  @MinLength(8, { message: 'Kata sandi baru minimal 8 karakter.' })
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).{8,}$/, {
    message: 'Kata sandi baru harus memuat huruf dan angka.',
  })
  kataSandiBaru: string;
}

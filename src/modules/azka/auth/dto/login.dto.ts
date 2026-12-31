import { IsOptional, IsString, MinLength } from 'class-validator';

export class LoginDto {
  // Nama pengguna, email, atau NIP Kader.
  @IsOptional()
  @IsString()
  identitas?: string;

  // Alias lama untuk identitas (kompatibilitas klien/test).
  @IsOptional()
  @IsString()
  email?: string;

  @IsString()
  @MinLength(1, { message: 'Kata sandi wajib diisi.' })
  password: string;
}

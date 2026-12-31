import { IsString, MinLength } from 'class-validator';

export class LupaSandiDto {
  @IsString()
  @MinLength(3, { message: 'Masukkan email, nama pengguna, atau NIP yang terdaftar.' })
  identitas: string;
}

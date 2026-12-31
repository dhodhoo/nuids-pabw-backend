import { IsString, MinLength } from 'class-validator';

export class ResetSandiDto {
  @IsString()
  @MinLength(10, { message: 'Token pemulihan tidak valid.' })
  token: string;

  @IsString()
  @MinLength(6, { message: 'Kata sandi baru minimal 6 karakter.' })
  kataSandiBaru: string;
}

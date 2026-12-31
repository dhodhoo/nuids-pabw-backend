import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class AjukanEskalasiDto {
  @IsString()
  @MinLength(10, { message: 'Catatan klinis minimal 10 karakter agar Konsulen punya konteks.' })
  @MaxLength(300, { message: 'Catatan klinis maksimal 300 karakter.' })
  catatanKlinis: string;

  @IsOptional()
  @IsString()
  idKunjungan?: string;
}

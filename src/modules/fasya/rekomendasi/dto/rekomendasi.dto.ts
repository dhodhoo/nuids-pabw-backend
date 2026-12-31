import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class GenerateRekomendasiDto {
  @IsOptional()
  @IsUUID('4', { message: 'ID rekomendasi tidak valid.' })
  idRekomendasi?: string;
}

export class UbahRekomendasiDto {
  @IsOptional()
  @IsString()
  @MinLength(20, { message: 'Isi rekomendasi minimal 20 karakter.' })
  @MaxLength(2000, { message: 'Isi rekomendasi maksimal 2000 karakter.' })
  isi?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300, { message: 'Pesan untuk orang tua maksimal 300 karakter.' })
  pesanKader?: string;
}

export class TolakRekomendasiDto {
  @IsString()
  @MinLength(20, { message: 'Alasan penolakan minimal 20 karakter.' })
  @MaxLength(500, { message: 'Alasan penolakan maksimal 500 karakter.' })
  alasan: string;
}

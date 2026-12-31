import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class KeputusanRujukDto {
  @IsIn(['rujuk_dsa', 'tangani_posyandu'], {
    message: 'Jenis keputusan harus rujuk_dsa atau tangani_posyandu.',
  })
  jenis: 'rujuk_dsa' | 'tangani_posyandu';

  @IsString()
  @MinLength(10, { message: 'Alasan keputusan minimal 10 karakter.' })
  @MaxLength(1000, { message: 'Alasan keputusan maksimal 1000 karakter.' })
  alasan: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000, { message: 'Instruksi tindak lanjut maksimal 1000 karakter.' })
  instruksi?: string;
}

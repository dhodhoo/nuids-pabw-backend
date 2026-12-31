import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class VerifikasiUkurDto {
  @IsIn(['valid', 'perlu_ukur_ulang'], {
    message: 'Status verifikasi harus valid atau perlu_ukur_ulang.',
  })
  status: 'valid' | 'perlu_ukur_ulang';

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Catatan verifikasi maksimal 500 karakter.' })
  catatan?: string;
}

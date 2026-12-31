import { IsBoolean, IsOptional, IsString, Matches } from 'class-validator';

export class SimpanReminderDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Format tanggal harus YYYY-MM-DD.' })
  tanggalPosyandu: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Format jam harus HH:MM.' })
  jam?: string;

  @IsBoolean()
  kanalEmail: boolean;
}

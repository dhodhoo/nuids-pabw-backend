import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class SimpanKunjunganDto {
  @IsUUID('4', { message: 'ID anak tidak valid.' })
  idAnak: string;

  @IsString()
  @MinLength(1, { message: 'Tanggal ukur wajib diisi.' })
  tanggalUkur: string;

  @Type(() => Number)
  @IsNumber({}, { message: 'Berat badan harus berupa angka.' })
  @Min(0.5, { message: 'Berat badan minimal 0,5 kg.' })
  @Max(40, { message: 'Berat badan maksimal 40 kg.' })
  beratKg: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Tinggi badan harus berupa angka.' })
  @Min(20, { message: 'Tinggi badan minimal 20 cm.' })
  @Max(150, { message: 'Tinggi badan maksimal 150 cm.' })
  tinggiCm: number;

  @IsIn(['telentang', 'berdiri'], { message: 'Cara ukur harus telentang atau berdiri.' })
  caraUkur: 'telentang' | 'berdiri';

  @IsOptional()
  @IsIn(['sehat', 'batuk-pilek', 'demam'], { message: 'Kondisi anak tidak dikenal.' })
  kondisi?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300, { message: 'Catatan maksimal 300 karakter.' })
  catatan?: string;

  @IsOptional()
  @IsBoolean()
  konfirmasiJanggal?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  alergi?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  preferensi?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1_000_000)
  anggaranHarian?: number;
}

import { IsString, MaxLength, MinLength } from 'class-validator';

export class CatatanTelaahDto {
  @IsString()
  @MinLength(5, { message: 'Catatan telaah minimal 5 karakter.' })
  @MaxLength(1000, { message: 'Catatan telaah maksimal 1000 karakter.' })
  isi: string;
}

export class MintaDataDto {
  @IsString()
  @MinLength(5, { message: 'Jelaskan data tambahan yang dibutuhkan (minimal 5 karakter).' })
  @MaxLength(500, { message: 'Permintaan data maksimal 500 karakter.' })
  isi: string;
}

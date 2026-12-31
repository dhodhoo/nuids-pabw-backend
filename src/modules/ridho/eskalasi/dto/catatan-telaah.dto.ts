import { IsString, MaxLength, MinLength } from 'class-validator';

export class JawabPermintaanDto {
  @IsString()
  @MinLength(5, { message: 'Jawaban Kader minimal 5 karakter.' })
  @MaxLength(1000, { message: 'Jawaban Kader maksimal 1000 karakter.' })
  jawaban: string;
}

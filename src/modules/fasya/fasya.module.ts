import { Module } from '@nestjs/common';
import { RekomendasiModule } from './rekomendasi/rekomendasi.module';
import { WaliModule } from './wali/wali.module';

// Modul milik Fasya: SD-04 Rekomendasi Gizi + Validasi, SD-09 monitoring Wali.
@Module({
  imports: [RekomendasiModule, WaliModule],
  exports: [RekomendasiModule, WaliModule],
})
export class FasyaModule {}

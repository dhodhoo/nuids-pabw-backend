import { Module } from '@nestjs/common';
import { ZscoreModule } from './zscore/zscore.module';
import { VisitsModule } from './kunjungan/visits.module';
import { KaderModule } from './kader/kader.module';
import { EskalasiModule } from './eskalasi/escalations.module';

// Modul milik Ridho: SD-03 Catat kunjungan + z-score, SD-06 Ajukan & Terima Eskalasi.
@Module({
  imports: [ZscoreModule, VisitsModule, KaderModule, EskalasiModule],
  exports: [ZscoreModule, VisitsModule, KaderModule, EskalasiModule],
})
export class RidhoModule {}

import { Module } from '@nestjs/common';
import { RekomendasiController, KonsulenValidasiController } from './rekomendasi.controller';
import { RekomendasiService } from './rekomendasi.service';
import { DeepseekService } from './deepseek.service';
import { AzkaModule } from '../../azka/azka.module';

@Module({
  imports: [AzkaModule],
  controllers: [RekomendasiController, KonsulenValidasiController],
  providers: [RekomendasiService, DeepseekService],
  exports: [RekomendasiService],
})
export class RekomendasiModule {}

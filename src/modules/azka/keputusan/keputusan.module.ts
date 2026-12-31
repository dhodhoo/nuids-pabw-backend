import { Module } from '@nestjs/common';
import { KeputusanController } from './keputusan.controller';
import { KeputusanService } from './keputusan.service';
import { DokumenController } from './dokumen.controller';
import { DokumenService } from './dokumen.service';
import { RidhoModule } from '../../ridho/ridho.module';

// SD-08: keputusan rujukan + dokumen PDF (milik Azka).
@Module({
  imports: [RidhoModule],
  controllers: [KeputusanController, DokumenController],
  providers: [KeputusanService, DokumenService],
  exports: [KeputusanService, DokumenService],
})
export class KeputusanModule {}

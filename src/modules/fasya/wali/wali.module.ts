import { Module } from '@nestjs/common';
import { WaliController } from './wali.controller';
import { WaliService } from './wali.service';
import { AzkaModule } from '../../azka/azka.module';

@Module({
  imports: [AzkaModule],
  controllers: [WaliController],
  providers: [WaliService],
  exports: [WaliService],
})
export class WaliModule {}

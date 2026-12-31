import { Module } from '@nestjs/common';
import { KaderController } from './kader.controller';
import { KaderService } from './kader.service';
import { AzkaModule } from '../../azka/azka.module';
import { EskalasiModule } from '../eskalasi/escalations.module';

@Module({
  imports: [AzkaModule, EskalasiModule],
  controllers: [KaderController],
  providers: [KaderService],
  exports: [KaderService],
})
export class KaderModule {}

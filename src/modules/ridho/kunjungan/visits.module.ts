import { Module } from '@nestjs/common';
import { VisitsController } from './visits.controller';
import { VisitsService } from './visits.service';
import { AzkaModule } from '../../azka/azka.module';
import { EskalasiModule } from '../eskalasi/escalations.module';

@Module({
  imports: [AzkaModule, EskalasiModule],
  controllers: [VisitsController],
  providers: [VisitsService],
  exports: [VisitsService],
})
export class VisitsModule {}

import { Module } from '@nestjs/common';
import {
  EskalasiController,
  InternalTasksController,
  KonsulenTinjauanController,
} from './escalations.controller';
import { EscalationsService } from './escalations.service';
import { AzkaModule } from '../../azka/azka.module';

@Module({
  imports: [AzkaModule],
  controllers: [EskalasiController, KonsulenTinjauanController, InternalTasksController],
  providers: [EscalationsService],
  exports: [EscalationsService],
})
export class EskalasiModule {}

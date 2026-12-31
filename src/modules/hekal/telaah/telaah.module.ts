import { Module } from '@nestjs/common';
import { TelaahController } from './telaah.controller';
import { TelaahService } from './telaah.service';
import { RidhoModule } from '../../ridho/ridho.module';

@Module({
  imports: [RidhoModule],
  controllers: [TelaahController],
  providers: [TelaahService],
  exports: [TelaahService],
})
export class TelaahModule {}

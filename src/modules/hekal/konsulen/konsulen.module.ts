import { Module } from '@nestjs/common';
import { KonsulenController } from './konsulen.controller';
import { KonsulenService } from './konsulen.service';
import { AzkaModule } from '../../azka/azka.module';

@Module({
  imports: [AzkaModule],
  controllers: [KonsulenController],
  providers: [KonsulenService],
  exports: [KonsulenService],
})
export class KonsulenModule {}

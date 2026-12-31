import { Global, Module } from '@nestjs/common';
import { ZscoreService } from './zscore.service';

@Global()
@Module({
  providers: [ZscoreService],
  exports: [ZscoreService],
})
export class ZscoreModule {}

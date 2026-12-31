import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { DatabaseService } from '../database/database.service';

@Controller('health')
export class HealthController {
  constructor(private readonly db: DatabaseService) {}

  @Public()
  @Get()
  async health() {
    const result = await this.db.query<{ sekarang: string }>('SELECT now()::text AS sekarang');
    return {
      status: 'ok',
      database: 'terhubung',
      waktuServer: result.rows[0]?.sekarang ?? new Date().toISOString(),
    };
  }
}

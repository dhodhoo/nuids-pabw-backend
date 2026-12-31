import { Controller, Get, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { KonsulenService } from './konsulen.service';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../../core/auth/decorators/roles.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';

@Controller('konsulen')
@Roles('konsulen')
export class KonsulenController {
  constructor(private readonly konsulen: KonsulenService) {}

  @Get('anak')
  daftarAnak(
    @CurrentUser() user: AuthUser,
    @Query('q') q?: string,
    @Query('alert') alert?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.konsulen.daftarAnak(user, q, alert, Number(page ?? 1), Number(limit ?? 5));
  }

  @Get('anak/:idAnak')
  detailAnak(@CurrentUser() user: AuthUser, @Param('idAnak', ParseUUIDPipe) idAnak: string) {
    return this.konsulen.detailAnak(user, idAnak);
  }

  @Get('laporan')
  laporan(@CurrentUser() user: AuthUser, @Query('bulan') bulan?: string) {
    return this.konsulen.laporan(user, bulan);
  }

  @Get('laporan/csv')
  async csv(
    @CurrentUser() user: AuthUser,
    @Query('bulan') bulan: string | undefined,
    @Res() res: Response,
  ) {
    const { filename, content } = await this.konsulen.csv(user, bulan);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(content);
  }
}

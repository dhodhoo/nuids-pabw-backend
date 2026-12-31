import { Controller, Get, Param, ParseUUIDPipe, Res } from '@nestjs/common';
import type { Response } from 'express';
import { DokumenService } from './dokumen.service';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';

@Controller('eskalasi')
export class DokumenController {
  constructor(private readonly dokumen: DokumenService) {}

  @Get(':idKasus/dokumen-rujukan.pdf')
  async unduh(
    @CurrentUser() user: AuthUser,
    @Param('idKasus', ParseUUIDPipe) idKasus: string,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.dokumen.buatPdf(user, idKasus);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}

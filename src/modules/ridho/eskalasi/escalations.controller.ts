import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { EscalationsService } from './escalations.service';
import { AjukanEskalasiDto } from './dto/ajukan-eskalasi.dto';
import { JawabPermintaanDto } from './dto/catatan-telaah.dto';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../../core/auth/decorators/roles.decorator';
import { Public } from '../../../core/auth/decorators/public.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';

@Controller('eskalasi')
export class EskalasiController {
  constructor(private readonly escalations: EscalationsService) {}

  // Kader: ajukan eskalasi untuk anak (UC-06).
  @Roles('kader')
  @Post('anak/:idAnak')
  ajukan(
    @CurrentUser() user: AuthUser,
    @Param('idAnak', ParseUUIDPipe) idAnak: string,
    @Body() dto: AjukanEskalasiDto,
  ) {
    return this.escalations.ajukan(user, idAnak, dto);
  }

  // Kader/Konsulen/Wali: detail kasus (dibatasi per Posyandu / wali).
  @Get(':idKasus')
  detail(@CurrentUser() user: AuthUser, @Param('idKasus', ParseUUIDPipe) idKasus: string) {
    return this.escalations.detailKasus(user, idKasus);
  }

  // UC-11 A1: Kader melengkapi data yang diminta Konsulen → kembali Dalam Telaah.
  @Roles('kader')
  @Post(':idKasus/jawab-data')
  @HttpCode(200)
  jawabData(
    @CurrentUser() user: AuthUser,
    @Param('idKasus', ParseUUIDPipe) idKasus: string,
    @Body() dto: JawabPermintaanDto,
  ) {
    return this.escalations.jawabPermintaanData(user, idKasus, dto);
  }
}

// Antrean & penerimaan kasus khusus Konsulen (prefix /konsulen/tinjauan).
@Controller('konsulen/tinjauan')
export class KonsulenTinjauanController {
  constructor(private readonly escalations: EscalationsService) {}

  // UC-10: antrean kasus eskalasi Posyandu binaan.
  @Roles('konsulen')
  @Get()
  antrean(@CurrentUser() user: AuthUser) {
    return this.escalations.antreanKonsulen(user);
  }

  // UC-10: terima kasus → status Dalam Telaah + notifikasi Kader.
  @Roles('konsulen')
  @Post(':idKasus/terima')
  @HttpCode(200)
  terima(@CurrentUser() user: AuthUser, @Param('idKasus', ParseUUIDPipe) idKasus: string) {
    return this.escalations.terimaKasus(user, idKasus);
  }
}

// Tugas terjadwal (Vercel Cron): pengingat eskalasi tertunda (UC-06 A2).
@Controller('internal/tasks')
export class InternalTasksController {
  constructor(private readonly escalations: EscalationsService) {}

  private cekRahasia(authorization?: string, cronSecret?: string) {
    const expected = process.env.CRON_SECRET;
    if (!expected) {
      throw new ServiceUnavailableException('CRON_SECRET belum diatur di server.');
    }
    const bearer = authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined;
    if (bearer !== expected && cronSecret !== expected) {
      throw new ForbiddenException('Akses tugas internal ditolak.');
    }
  }

  @Public()
  @Post('eskalasi-tertunda')
  @HttpCode(200)
  pengingatEskalasiTertunda(
    @Headers('authorization') authorization?: string,
    @Headers('x-cron-secret') cronSecret?: string,
  ) {
    this.cekRahasia(authorization, cronSecret);
    return this.escalations.buatPengingatEskalasiTertunda();
  }

  @Public()
  @Get('eskalasi-tertunda')
  pengingatEskalasiTertundaGet(
    @Headers('authorization') authorization?: string,
    @Headers('x-cron-secret') cronSecret?: string,
  ) {
    this.cekRahasia(authorization, cronSecret);
    return this.escalations.buatPengingatEskalasiTertunda();
  }
}

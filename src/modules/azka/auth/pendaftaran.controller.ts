import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { PendaftaranService } from './pendaftaran.service';
import { Public } from '../../../core/auth/decorators/public.decorator';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../../core/auth/decorators/roles.decorator';
import { RateLimit } from '../../../core/auth/decorators/rate-limit.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';
import {
  AktivasiDto,
  AjakanKaderDto,
  DaftarKaderDto,
  DaftarKonsulenDto,
  PosyanduKlaimDto,
  PutusanTautanDto,
  TautanKonsulenDto,
  TerimaAjakanDto,
  UbahPosyanduDto,
} from './dto/pendaftaran.dto';

// Endpoint pendaftaran/verifikasi publik (tanpa admin).
@Controller('pendaftaran')
export class PendaftaranController {
  constructor(private readonly pendaftaran: PendaftaranService) {}

  @Public()
  @Get('posyandu')
  daftarPosyandu(@Query('q') q?: string) {
    return this.pendaftaran.daftarPosyandu(q);
  }

  @Public()
  @RateLimit(5, 60_000)
  @Post('kader')
  daftarKader(@Body() dto: DaftarKaderDto) {
    return this.pendaftaran.daftarKader(dto);
  }

  @Public()
  @RateLimit(5, 60_000)
  @Post('konsulen')
  daftarKonsulen(@Body() dto: DaftarKonsulenDto) {
    return this.pendaftaran.daftarKonsulen(dto);
  }

  @Public()
  @Get('ajakan/:token')
  infoAjakan(@Param('token') token: string) {
    return this.pendaftaran.infoAjakan(token);
  }

  @Post('ajakan/terima')
  @HttpCode(200)
  terimaAjakan(@CurrentUser() user: AuthUser, @Body() dto: TerimaAjakanDto) {
    return this.pendaftaran.terimaAjakan(user, dto.token);
  }

  @Public()
  @Get('aktivasi/:token')
  infoAktivasi(@Param('token') token: string) {
    return this.pendaftaran.infoAktivasi(token);
  }

  @Public()
  @RateLimit(10, 60_000)
  @Post('aktivasi')
  @HttpCode(200)
  aktivasi(@Body() dto: AktivasiDto) {
    return this.pendaftaran.aktivasiWali(dto);
  }
}

// Panel Kader: status Posyandu, undang Kader, permintaan tautan Konsulen, undangan wali.
@Controller('kader/posyandu')
@Roles('kader')
export class PanelPosyanduController {
  constructor(private readonly pendaftaran: PendaftaranService) {}

  @Get()
  panel(@CurrentUser() user: AuthUser) {
    return this.pendaftaran.panelKader(user);
  }

  @Patch('profil')
  ubahProfil(@CurrentUser() user: AuthUser, @Body() dto: UbahPosyanduDto) {
    return this.pendaftaran.ubahPosyandu(user, dto);
  }

  @Post('ajakan')
  undang(@CurrentUser() user: AuthUser, @Body() dto: AjakanKaderDto) {
    return this.pendaftaran.undangKader(user, dto);
  }

  @Delete('ajakan/:idAjakan')
  batalkanAjakan(@CurrentUser() user: AuthUser, @Param('idAjakan', ParseUUIDPipe) idAjakan: string) {
    return this.pendaftaran.batalkanAjakan(user, idAjakan);
  }

  @Post('konsulen/:idKonsulen/putusan')
  @HttpCode(200)
  putusanTautan(
    @CurrentUser() user: AuthUser,
    @Param('idKonsulen', ParseUUIDPipe) idKonsulen: string,
    @Body() dto: PutusanTautanDto,
  ) {
    return this.pendaftaran.putusanTautanKonsulen(user, idKonsulen, dto);
  }

  @Post('anak/:idAnak/undangan/kirim-ulang')
  @HttpCode(200)
  kirimUlangUndangan(@CurrentUser() user: AuthUser, @Param('idAnak', ParseUUIDPipe) idAnak: string) {
    return this.pendaftaran.kirimUlangUndanganWali(user, idAnak);
  }

  @Delete('anak/:idAnak/undangan')
  batalkanUndangan(@CurrentUser() user: AuthUser, @Param('idAnak', ParseUUIDPipe) idAnak: string) {
    return this.pendaftaran.batalkanUndanganWali(user, idAnak);
  }
}

// Panel Konsulen: status verifikasi SIP + ajukan tautan Posyandu.
@Controller('konsulen/posyandu')
@Roles('konsulen')
export class PanelKonsulenController {
  constructor(private readonly pendaftaran: PendaftaranService) {}

  @Get()
  panel(@CurrentUser() user: AuthUser) {
    return this.pendaftaran.panelKonsulen(user);
  }

  @RateLimit(10, 60_000)
  @Post('tautan')
  ajukanTautan(@CurrentUser() user: AuthUser, @Body() dto: TautanKonsulenDto) {
    return this.pendaftaran.ajukanTautan(user, dto);
  }
}

export { PosyanduKlaimDto };

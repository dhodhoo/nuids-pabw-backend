import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { RekomendasiService } from './rekomendasi.service';
import {
  GenerateRekomendasiDto,
  TolakRekomendasiDto,
  UbahRekomendasiDto,
} from './dto/rekomendasi.dto';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../../core/auth/decorators/roles.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';

@Controller('rekomendasi')
export class RekomendasiController {
  constructor(private readonly rekomendasi: RekomendasiService) {}

  @Get('anak/:idAnak')
  daftar(@CurrentUser() user: AuthUser, @Param('idAnak', ParseUUIDPipe) idAnak: string) {
    return this.rekomendasi.daftar(user, idAnak);
  }

  @Roles('kader')
  @Post('anak/:idAnak/generate')
  generate(
    @CurrentUser() user: AuthUser,
    @Param('idAnak', ParseUUIDPipe) idAnak: string,
    @Body() dto: GenerateRekomendasiDto,
  ) {
    return this.rekomendasi.generate(user, idAnak, dto);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.rekomendasi.detail(user, id);
  }

  @Roles('kader')
  @Patch(':id')
  ubah(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UbahRekomendasiDto,
  ) {
    return this.rekomendasi.ubah(user, id, dto);
  }

  @Roles('kader')
  @Post(':id/kirim')
  @HttpCode(200)
  kirim(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.rekomendasi.kirim(user, id);
  }
}

@Controller('konsulen/validasi')
@Roles('konsulen')
export class KonsulenValidasiController {
  constructor(private readonly rekomendasi: RekomendasiService) {}

  @Get()
  antrean(@CurrentUser() user: AuthUser) {
    return this.rekomendasi.antreanValidasi(user);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.rekomendasi.detailValidasi(user, id);
  }

  @Post(':id/setujui')
  @HttpCode(200)
  setujui(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.rekomendasi.setujui(user, id);
  }

  @Post(':id/tolak')
  @HttpCode(200)
  tolak(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TolakRekomendasiDto,
  ) {
    return this.rekomendasi.tolak(user, id, dto.alasan);
  }
}

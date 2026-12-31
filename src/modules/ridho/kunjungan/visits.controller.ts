import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { VisitsService } from './visits.service';
import { SimpanKunjunganDto } from './dto/simpan-kunjungan.dto';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../../core/auth/decorators/roles.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';

@Controller('kader/kunjungan')
export class VisitsController {
  constructor(private readonly visits: VisitsService) {}

  // Pra-cek nilai janggal sebelum menyimpan (UC-04 A1).
  @Roles('kader')
  @Get('cek-janggal')
  async cekJanggal(
    @CurrentUser() user: AuthUser,
    @Query('idAnak') idAnak: string,
    @Query('beratKg') beratKg: string,
    @Query('tinggiCm') tinggiCm: string,
  ) {
    return this.visits.cekJanggal(idAnak, user.idPosyandu, Number(beratKg), Number(tinggiCm));
  }

  // Simpan kunjungan + hitung z-score + Growth Alert (UC-04).
  @Roles('kader')
  @Post()
  simpan(@CurrentUser() user: AuthUser, @Body() dto: SimpanKunjunganDto) {
    return this.visits.simpan(user, dto);
  }

  // Detail kunjungan + hasil gizi + grafik (halaman hasil pertumbuhan).
  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.visits.detailKunjungan(user, id);
  }
}

import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { KaderService } from './kader.service';
import { ChildrenService } from '../../azka/anak/children.service';
import { TambahWaliDto } from '../../azka/anak/dto/anak.dto';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../../core/auth/decorators/roles.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';

// Endpoint baca khusus Kader (prefix /kader).
@Controller('kader')
export class KaderController {
  constructor(
    private readonly kader: KaderService,
    private readonly children: ChildrenService,
  ) {}

  // Antrean hari ini: daftar anak aktif + ringkasan + kasus aktif (SD-03 / UC-04).
  @Roles('kader')
  @Get('antrean')
  antrean(
    @CurrentUser() user: AuthUser,
    @Query('q') cari?: string,
    @Query('filter') filter?: string,
  ) {
    return this.kader.antrean(user, cari, filter);
  }

  @Roles('kader')
  @Get('ringkasan')
  ringkasan(@CurrentUser() user: AuthUser) {
    return this.kader.ringkasan(user);
  }

  // Detail anak + riwayat kunjungan + grafik + eskalasi aktif.
  @Roles('kader', 'konsulen')
  @Get('anak/:idAnak')
  detailAnak(@CurrentUser() user: AuthUser, @Param('idAnak', ParseUUIDPipe) idAnak: string) {
    return this.kader.detailAnak(user, idAnak);
  }

  // Daftar akun wali di Posyandu (dibuat terpisah dari tambah anak).
  @Roles('kader')
  @Get('wali')
  async daftarWali(@CurrentUser() user: AuthUser) {
    if (!user.idPosyandu) return { data: [] };
    return { data: await this.children.daftarWali(user.idPosyandu) };
  }

  // Buat akun wali baru + kirim undangan aktivasi (tanpa harus membuat anak).
  @Roles('kader')
  @Post('wali')
  tambahWali(@CurrentUser() user: AuthUser, @Body() dto: TambahWaliDto) {
    return this.children.buatWali(user, dto);
  }

  @Roles('kader')
  @Post('wali/:idWali/kirim-ulang')
  kirimUlangUndanganWali(
    @CurrentUser() user: AuthUser,
    @Param('idWali', ParseUUIDPipe) idWali: string,
  ) {
    return this.children.kirimUlangUndanganWali(user, idWali);
  }

  @Roles('kader')
  @Delete('wali/:idWali/undangan')
  batalkanUndanganWali(
    @CurrentUser() user: AuthUser,
    @Param('idWali', ParseUUIDPipe) idWali: string,
  ) {
    return this.children.batalkanUndanganWali(user, idWali);
  }

  // UC-03 A2: proses permintaan hapus data anak (khusus Kader Posyandu).
  @Roles('kader')
  @Post('anak/:idAnak/proses-hapus')
  prosesHapus(@CurrentUser() user: AuthUser, @Param('idAnak', ParseUUIDPipe) idAnak: string) {
    return this.children.prosesHapusData(user, idAnak);
  }

  // Halaman hasil pertumbuhan (opsional ?kunjungan=id untuk kunjungan tertentu).
  @Roles('kader', 'konsulen', 'orang_tua')
  @Get('hasil/:idAnak')
  hasil(
    @CurrentUser() user: AuthUser,
    @Param('idAnak', ParseUUIDPipe) idAnak: string,
    @Query('kunjungan') idKunjungan?: string,
  ) {
    return this.kader.hasilAnak(user, idAnak, idKunjungan);
  }
}

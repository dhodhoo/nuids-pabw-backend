import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { TelaahService } from './telaah.service';
import { CatatanTelaahDto, MintaDataDto } from './dto/catatan-telaah.dto';
import { VerifikasiUkurDto } from './dto/verifikasi-ukur.dto';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../../core/auth/decorators/roles.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';

@Controller('konsulen/tinjauan')
export class TelaahController {
  constructor(private readonly telaah: TelaahService) {}

  @Roles('konsulen')
  @Post(':idKasus/catatan')
  catatan(
    @CurrentUser() user: AuthUser,
    @Param('idKasus', ParseUUIDPipe) idKasus: string,
    @Body() dto: CatatanTelaahDto,
  ) {
    return this.telaah.tulisCatatanTelaah(user, idKasus, dto);
  }

  @Roles('konsulen')
  @Post(':idKasus/minta-data')
  @HttpCode(200)
  mintaData(
    @CurrentUser() user: AuthUser,
    @Param('idKasus', ParseUUIDPipe) idKasus: string,
    @Body() dto: MintaDataDto,
  ) {
    return this.telaah.mintaDataTambahan(user, idKasus, dto);
  }

  @Roles('konsulen')
  @Post(':idKasus/verifikasi')
  @HttpCode(200)
  verifikasi(
    @CurrentUser() user: AuthUser,
    @Param('idKasus', ParseUUIDPipe) idKasus: string,
    @Body() dto: VerifikasiUkurDto,
  ) {
    return this.telaah.verifikasiUkur(user, idKasus, dto);
  }
}

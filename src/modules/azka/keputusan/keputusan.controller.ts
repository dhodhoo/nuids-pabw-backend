import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { KeputusanService } from './keputusan.service';
import { KeputusanRujukDto } from './dto/keputusan-rujuk.dto';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../../core/auth/decorators/roles.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';

@Controller('konsulen/tinjauan')
export class KeputusanController {
  constructor(private readonly keputusan: KeputusanService) {}

  // SD-08 / UC-13: tetapkan keputusan rujuk DSA atau tangani di Posyandu.
  @Roles('konsulen')
  @Post(':idKasus/keputusan')
  @HttpCode(200)
  tetapkan(
    @CurrentUser() user: AuthUser,
    @Param('idKasus', ParseUUIDPipe) idKasus: string,
    @Body() dto: KeputusanRujukDto,
  ) {
    return this.keputusan.tetapkanKeputusan(user, idKasus, dto);
  }
}

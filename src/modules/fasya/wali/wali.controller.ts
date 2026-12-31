import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { WaliService } from './wali.service';
import { AksiConsentDto } from './dto/consent.dto';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../../core/auth/decorators/roles.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';

@Controller('wali')
@Roles('orang_tua')
export class WaliController {
  constructor(private readonly wali: WaliService) {}

  @Get('anak/:idAnak')
  dashboard(@CurrentUser() user: AuthUser, @Param('idAnak', ParseUUIDPipe) idAnak: string) {
    return this.wali.dashboard(user, idAnak);
  }

  @Post('anak/:idAnak/consent')
  aksiConsent(
    @CurrentUser() user: AuthUser,
    @Param('idAnak', ParseUUIDPipe) idAnak: string,
    @Body() dto: AksiConsentDto,
  ) {
    return this.wali.aksiConsent(user, idAnak, dto);
  }
}

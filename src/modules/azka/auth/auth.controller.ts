import { Body, Controller, HttpCode, Patch, Post, Get } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { LupaSandiDto } from './dto/lupa-sandi.dto';
import { ResetSandiDto } from './dto/reset-sandi.dto';
import { UbahKataSandiDto, UbahProfilDto } from './dto/akun.dto';
import { Public } from '../../../core/auth/decorators/public.decorator';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { RateLimit } from '../../../core/auth/decorators/rate-limit.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @RateLimit(20, 60_000)
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.identitas ?? dto.email ?? '', dto.password);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.profil(user);
  }

  @Post('logout')
  logout(@CurrentUser() user: AuthUser) {
    return this.auth.logout(user);
  }

  @Patch('profil')
  ubahProfil(@CurrentUser() user: AuthUser, @Body() dto: UbahProfilDto) {
    return this.auth.ubahProfil(user, dto);
  }

  @Post('ubah-kata-sandi')
  @HttpCode(200)
  ubahKataSandi(@CurrentUser() user: AuthUser, @Body() dto: UbahKataSandiDto) {
    return this.auth.ubahKataSandi(user, dto);
  }

  @Public()
  @RateLimit(5, 60_000)
  @Post('lupa-kata-sandi')
  @HttpCode(200)
  lupaKataSandi(@Body() dto: LupaSandiDto) {
    return this.auth.lupaKataSandi(dto.identitas);
  }

  @Public()
  @Post('reset-kata-sandi')
  @HttpCode(200)
  resetKataSandi(@Body() dto: ResetSandiDto) {
    return this.auth.resetKataSandi(dto.token, dto.kataSandiBaru);
  }
}

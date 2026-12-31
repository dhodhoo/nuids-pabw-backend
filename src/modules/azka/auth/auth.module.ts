import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { VerifikasiService } from './verifikasi.service';
import { PendaftaranService } from './pendaftaran.service';
import { PendaftaranController, PanelKonsulenController, PanelPosyanduController } from './pendaftaran.controller';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../core/auth/guards/roles.guard';
import { RateLimitGuard } from '../../../core/auth/guards/rate-limit.guard';

@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: process.env.JWT_SECRET ?? 'nuids-dev-secret-ganti-di-produksi',
      signOptions: { expiresIn: Number(process.env.JWT_EXPIRES_SECONDS ?? 43200) },
    }),
  ],
  controllers: [AuthController, PendaftaranController, PanelPosyanduController, PanelKonsulenController],
  providers: [
    AuthService,
    VerifikasiService,
    PendaftaranService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
  ],
  exports: [AuthService, VerifikasiService, PendaftaranService],
})
export class AuthModule {}

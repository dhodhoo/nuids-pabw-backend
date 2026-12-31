import { Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';

@Controller('notifikasi')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  daftar(@CurrentUser() user: AuthUser, @Query('belumDibaca') belumDibaca?: string) {
    return this.notifications.daftar(user.id, belumDibaca === 'true' || belumDibaca === '1');
  }

  @Post('baca-semua')
  bacaSemua(@CurrentUser() user: AuthUser) {
    return this.notifications.tandaiSemuaDibaca(user.id);
  }

  @Post(':id/baca')
  baca(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.tandaiDibaca(user.id, id);
  }
}

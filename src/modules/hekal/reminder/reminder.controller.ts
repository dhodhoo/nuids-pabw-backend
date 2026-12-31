import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ReminderService } from './reminder.service';
import { SimpanReminderDto } from './dto/simpan-reminder.dto';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../../core/auth/decorators/roles.decorator';
import { Public } from '../../../core/auth/decorators/public.decorator';
import type { AuthUser } from '../../../core/auth/auth.types';

@Controller('reminder')
export class ReminderController {
  constructor(private readonly reminder: ReminderService) {}

  @Roles('kader')
  @Get()
  ambil(@CurrentUser() user: AuthUser) {
    return this.reminder.ambil(user);
  }

  @Roles('kader')
  @Post()
  simpan(@CurrentUser() user: AuthUser, @Body() dto: SimpanReminderDto) {
    return this.reminder.simpan(user, dto);
  }
}

@Controller('internal/tasks')
export class ReminderTasksController {
  constructor(private readonly reminder: ReminderService) {}

  private cekRahasia(authorization?: string, cronSecret?: string) {
    const expected = process.env.CRON_SECRET;
    if (!expected) {
      throw new ServiceUnavailableException('CRON_SECRET belum diatur di server.');
    }
    const bearer = authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined;
    if (bearer !== expected && cronSecret !== expected) {
      throw new ForbiddenException('Akses tugas internal ditolak.');
    }
  }

  @Public()
  @Post('reminder-kunjungan')
  @HttpCode(200)
  kirimPost(
    @Headers('authorization') authorization?: string,
    @Headers('x-cron-secret') cronSecret?: string,
  ) {
    this.cekRahasia(authorization, cronSecret);
    return this.reminder.kirimPengingatJatuhTempo();
  }

  @Public()
  @Get('reminder-kunjungan')
  kirimGet(
    @Headers('authorization') authorization?: string,
    @Headers('x-cron-secret') cronSecret?: string,
  ) {
    this.cekRahasia(authorization, cronSecret);
    return this.reminder.kirimPengingatJatuhTempo();
  }
}

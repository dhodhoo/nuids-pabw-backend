import { Module } from '@nestjs/common';
import { ReminderModule } from './reminder/reminder.module';
import { TelaahModule } from './telaah/telaah.module';
import { KonsulenModule } from './konsulen/konsulen.module';

// Modul milik Hekal: SD-05 Reminder, SD-07 Verifikasi & Telaah, pendukung Konsulen.
@Module({
  imports: [ReminderModule, TelaahModule, KonsulenModule],
  exports: [ReminderModule, TelaahModule, KonsulenModule],
})
export class HekalModule {}

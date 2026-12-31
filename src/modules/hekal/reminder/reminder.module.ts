import { Module } from '@nestjs/common';
import { ReminderController, ReminderTasksController } from './reminder.controller';
import { ReminderService } from './reminder.service';

@Module({
  controllers: [ReminderController, ReminderTasksController],
  providers: [ReminderService],
  exports: [ReminderService],
})
export class ReminderModule {}

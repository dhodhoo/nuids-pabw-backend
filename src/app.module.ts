import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './core/database/database.module';
import { AuditModule } from './core/audit/audit.module';
import { NotificationsModule } from './core/notifications/notifications.module';
import { EmailModule } from './core/email/email.module';
import { AzkaModule } from './modules/azka/azka.module';
import { KeputusanModule } from './modules/azka/keputusan/keputusan.module';
import { RidhoModule } from './modules/ridho/ridho.module';
import { HekalModule } from './modules/hekal/hekal.module';
import { FasyaModule } from './modules/fasya/fasya.module';
import { HealthController } from './core/common/health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    AuditModule,
    NotificationsModule,
    EmailModule,
    AzkaModule,
    KeputusanModule,
    RidhoModule,
    HekalModule,
    FasyaModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

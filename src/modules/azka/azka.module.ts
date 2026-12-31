import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { ChildrenModule } from './anak/children.module';

// Modul milik Azka: SD-01 auth, SD-02 data anak + consent.
// KeputusanModule (SD-08) ada di folder yang sama tetapi diimpor langsung AppModule
// untuk menghindari ketergantungan melingkar dengan RidhoModule.
@Module({
  imports: [AuthModule, ChildrenModule],
  exports: [AuthModule, ChildrenModule],
})
export class AzkaModule {}

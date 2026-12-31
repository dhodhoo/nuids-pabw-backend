import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ChildrenService } from './children.service';
import { KATALOG_CONSENT } from './consent-katalog';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { Roles } from '../../../core/auth/decorators/roles.decorator';
import { AuditService } from '../../../core/audit/audit.service';
import { todayString } from '../../../core/common/date.util';
import type { AuthUser } from '../../../core/auth/auth.types';
import { TambahAnakDto, UbahAnakDto } from './dto/anak.dto';

@Controller('anak')
export class ChildrenController {
  constructor(
    private readonly children: ChildrenService,
    private readonly audit: AuditService,
  ) {}

  // Daftar anak (Kader & Konsulen melihat anak di Posyandu-nya; Orang Tua hanya anak sendiri).
  @Get()
  async daftar(@CurrentUser() user: AuthUser, @Query('q') q?: string) {
    const hariIni = todayString();
    if (user.peran === 'orang_tua') {
      const hasil = await this.children.daftarAnakWali(user.id, hariIni);
      const kata = (q ?? '').trim().toLowerCase();
      return { data: kata ? hasil.filter((a) => a.nama.toLowerCase().includes(kata) || a.nik.includes(kata)) : hasil };
    }
    const semua = await this.children.daftarAnak(user.idPosyandu as string, hariIni);
    const kata = (q ?? '').trim().toLowerCase();
    const data = kata
      ? semua.filter((anak) => anak.nama.toLowerCase().includes(kata) || anak.nik.includes(kata))
      : semua;
    await this.audit.log({
      idPengguna: user.id,
      aksi: 'lihat_daftar_anak',
      objek: 'anak',
      detail: { jumlah: data.length },
    });
    return { data };
  }

  @Get(':id')
  async detail(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const hariIni = todayString();
    const anak =
      user.peran === 'orang_tua'
        ? await this.children.wajibAnakMilikWali(id, user.id, hariIni)
        : await this.children.wajibAnak(id, user.idPosyandu, hariIni);
    const consent = await this.children.consentTerkini(anak.id);
    const riwayatConsent = await this.children.riwayatConsent(anak.id);
    const bolehLihatKunjungan =
      user.peran !== 'orang_tua' || consent?.status === 'aktif';
    const kunjungan = bolehLihatKunjungan ? await this.children.riwayatKunjungan(anak.id) : [];
    const waliAkun = await this.children.infoWali(anak.idWali);
    const undangan =
      user.peran === 'orang_tua' ? null : await this.children.undanganWaliTerkini(anak.idWali);
    await this.audit.log({
      idPengguna: user.id,
      aksi: 'lihat_data_anak',
      objek: 'anak',
      idObjek: anak.id,
    });
    return {
      data: {
        ...anak,
        consent,
        riwayatConsent,
        rincianConsent: await this.children.rincianConsent(anak.id),
        kunjungan,
        waliAkun,
        undangan,
      },
    };
  }

  @Roles('kader')
  @Post()
  tambah(@CurrentUser() user: AuthUser, @Body() dto: TambahAnakDto) {
    return this.children.buatAnak(user, dto);
  }

  @Roles('kader')
  @Patch(':id')
  ubah(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UbahAnakDto,
  ) {
    return this.children.perbaruiAnak(user, id, dto);
  }

  @Get(':id/consent')
  async consent(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const hariIni = todayString();
    if (user.peran === 'orang_tua') {
      await this.children.wajibAnakMilikWali(id, user.id, hariIni);
    } else {
      await this.children.wajibAnak(id, user.idPosyandu, hariIni);
    }
    return {
      consent: await this.children.consentTerkini(id),
      riwayat: await this.children.riwayatConsent(id),
      katalog: KATALOG_CONSENT,
      rincian: await this.children.rincianConsent(id),
    };
  }
}

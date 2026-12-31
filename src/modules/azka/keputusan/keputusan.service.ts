import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../../core/database/database.service';
import { AuditService } from '../../../core/audit/audit.service';
import { NotificationsService } from '../../../core/notifications/notifications.service';
import { EscalationsService } from '../../ridho/eskalasi/escalations.service';
import { STATUS_KASUS_LABEL } from '../../../core/common/status';
import { todayString } from '../../../core/common/date.util';
import type { AuthUser } from '../../../core/auth/auth.types';
import type { KeputusanRujukDto } from './dto/keputusan-rujuk.dto';

// SD-08 / UC-13: Konsulen menetapkan keputusan rujukan atau penanganan di Posyandu.
@Injectable()
export class KeputusanService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly escalations: EscalationsService,
    private readonly notifications: NotificationsService,
  ) {}

  async tetapkanKeputusan(user: AuthUser, idKasus: string, dto: KeputusanRujukDto) {
    const hariIni = todayString();
    const tahun = hariIni.slice(0, 4);

    await this.db.transaction(async (client) => {
      const kasus = await this.kunciKasusUntukKonsulen(client, idKasus, user);
      if (kasus.status !== 'siap_diputuskan') {
        throw new ConflictException({
          kode: 'STATUS_TIDAK_VALID',
          pesan: `Keputusan hanya dapat ditetapkan saat kasus berstatus Siap Diputuskan (status saat ini: ${STATUS_KASUS_LABEL[kasus.status] ?? kasus.status}).`,
        });
      }
      const alasan = dto.alasan.trim();
      const instruksi = dto.instruksi?.trim() || null;

      const keputusan = await client.query<{ id_keputusan: string }>(
        `INSERT INTO keputusan_rujuk (id_kasus, id_konsulen, jenis, alasan, instruksi)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id_keputusan`,
        [idKasus, user.id, dto.jenis, alasan, instruksi],
      );
      const idKeputusan = keputusan.rows[0].id_keputusan;

      let nomorDokumen: string | null = null;
      if (dto.jenis === 'rujuk_dsa') {
        const nomor = await client.query<{ nomor: number }>(
          `SELECT nextval('dokumen_rujukan_seq') AS nomor`,
        );
        nomorDokumen = `RJK-${tahun}-${String(nomor.rows[0].nomor).padStart(4, '0')}`;
        await client.query(
          `INSERT INTO dokumen_rujukan (id_keputusan, nomor, tanggal, tujuan)
           VALUES ($1, $2, $3, $4)`,
          [idKeputusan, nomorDokumen, hariIni, 'Puskesmas terdekat / Dokter Spesialis Anak (DSA)'],
        );
      }

      await client.query(
        `UPDATE kasus_eskalasi SET status = 'selesai', selesai_pada = now() WHERE id_kasus = $1`,
        [idKasus],
      );

      const jenisLabel = dto.jenis === 'rujuk_dsa' ? 'Rujuk ke DSA' : 'Tangani di Posyandu';
      await this.notifications.kirim(
        {
          idPengguna: kasus.id_kader,
          idKasus,
          jenis: 'keputusan_rujukan',
          judul: `Keputusan rujukan ${kasus.kode}`,
          isi: `${kasus.nama_anak}: ${jenisLabel}. ${alasan}`,
          tautan: `/kader/eskalasi/status/${idKasus}`,
          kunciDedupe: `keputusan_rujukan:kader:${idKasus}`,
        },
        client,
      );

      if (kasus.id_wali) {
        await this.notifications.kirim(
          {
            idPengguna: kasus.id_wali,
            idKasus,
            jenis: 'keputusan_rujukan',
            judul: `Keputusan Konsulen untuk ${kasus.nama_anak}`,
            isi: `${jenisLabel}. ${alasan}`,
            tautan: `/wali/saran?anak=${kasus.id_anak}`,
            kunciDedupe: `keputusan_rujukan:wali:${idKasus}`,
          },
          client,
        );
      }

      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'tetapkan_keputusan',
        objek: 'kasus_eskalasi',
        idObjek: idKasus,
        detail: { kode: kasus.kode, jenis: dto.jenis, nomorDokumen },
      });
    });

    return this.escalations.detailKasus(user, idKasus, false);
  }

  private async kunciKasusUntukKonsulen(client: PoolClient, idKasus: string, user: AuthUser) {
    const hasil = await client.query<{
      id_kasus: string;
      kode: string;
      status: string;
      id_anak: string;
      id_kader: string;
      id_wali: string | null;
      id_posyandu: string;
      nama_anak: string;
    }>(
      `SELECT ke.id_kasus, ke.kode, ke.status::text AS status, ke.id_anak, ke.id_kader,
              a.id_wali, a.id_posyandu, a.nama AS nama_anak
         FROM kasus_eskalasi ke
         JOIN anak a ON a.id_anak = ke.id_anak
        WHERE ke.id_kasus = $1
        FOR UPDATE OF ke`,
      [idKasus],
    );
    const row = hasil.rows[0];
    if (!row || row.id_posyandu !== user.idPosyandu) {
      throw new NotFoundException('Kasus eskalasi tidak ditemukan di Posyandu binaan Anda.');
    }
    return row;
  }
}

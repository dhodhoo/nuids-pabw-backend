import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../../core/database/database.service';
import { AuditService } from '../../../core/audit/audit.service';
import { NotificationsService } from '../../../core/notifications/notifications.service';
import { EscalationsService } from '../../ridho/eskalasi/escalations.service';
import { STATUS_KASUS_LABEL } from '../../../core/common/status';
import type { AuthUser } from '../../../core/auth/auth.types';
import type { CatatanTelaahDto, MintaDataDto } from './dto/catatan-telaah.dto';
import type { VerifikasiUkurDto } from './dto/verifikasi-ukur.dto';

// SD-07 / UC-11, UC-12: catatan telaah, permintaan data tambahan, verifikasi hasil ukur.
@Injectable()
export class TelaahService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly escalations: EscalationsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** UC-11 langkah 3: simpan catatan telaah beserta waktu & identitas Konsulen. */
  async tulisCatatanTelaah(user: AuthUser, idKasus: string, dto: CatatanTelaahDto) {
    return this.db.transaction(async (client) => {
      const kasus = await this.kunciKasusUntukKonsulen(client, idKasus, user);
      if (kasus.status !== 'dalam_telaah') {
        throw new ConflictException({
          kode: 'STATUS_TIDAK_VALID',
          pesan: `Catatan telaah hanya dapat ditulis saat kasus berstatus Dalam Telaah (status saat ini: ${STATUS_KASUS_LABEL[kasus.status] ?? kasus.status}).`,
        });
      }
      const catatan = await client.query<{ id_catatan: string; waktu: string }>(
        `INSERT INTO catatan_telaah (id_kasus, id_konsulen, isi)
         VALUES ($1, $2, $3)
         RETURNING id_catatan, waktu::text AS waktu`,
        [idKasus, user.id, dto.isi.trim()],
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'tulis_catatan_telaah',
        objek: 'kasus_eskalasi',
        idObjek: idKasus,
        detail: { kode: kasus.kode },
      });
      return {
        id: catatan.rows[0].id_catatan,
        waktu: catatan.rows[0].waktu,
        isi: dto.isi.trim(),
        konsulen: user.nama,
      };
    });
  }

  /** UC-11 A1: Konsulen meminta data tambahan → status Menunggu Data + notifikasi Kader. */
  async mintaDataTambahan(user: AuthUser, idKasus: string, dto: MintaDataDto) {
    return this.db.transaction(async (client) => {
      const kasus = await this.kunciKasusUntukKonsulen(client, idKasus, user);
      if (kasus.status !== 'dalam_telaah') {
        throw new ConflictException({
          kode: 'STATUS_TIDAK_VALID',
          pesan: `Permintaan data hanya dapat dikirim saat kasus berstatus Dalam Telaah (status saat ini: ${STATUS_KASUS_LABEL[kasus.status] ?? kasus.status}).`,
        });
      }
      const permintaan = await client.query<{ id_permintaan: string }>(
        `INSERT INTO permintaan_data (id_kasus, id_konsulen, isi)
         VALUES ($1, $2, $3)
         RETURNING id_permintaan`,
        [idKasus, user.id, dto.isi.trim()],
      );
      const idPermintaan = permintaan.rows[0].id_permintaan;
      await client.query(
        `UPDATE kasus_eskalasi SET status = 'menunggu_data' WHERE id_kasus = $1`,
        [idKasus],
      );
      await this.notifications.kirim(
        {
          idPengguna: kasus.id_kader,
          idKasus,
          jenis: 'permintaan_data',
          judul: `Konsulen meminta data tambahan (${kasus.kode})`,
          isi: `${user.nama}: ${dto.isi.trim()}`,
          tautan: `/kader/eskalasi/status/${idKasus}`,
          kunciDedupe: `permintaan_data:${idPermintaan}`,
        },
        client,
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'minta_data_tambahan',
        objek: 'kasus_eskalasi',
        idObjek: idKasus,
        detail: { kode: kasus.kode, idPermintaan },
      });
      return {
        idPermintaan,
        id: idKasus,
        status: 'menunggu_data',
        statusLabel: STATUS_KASUS_LABEL.menunggu_data,
      };
    });
  }

  /** UC-12: Konsulen memverifikasi hasil ukur (valid → Siap Diputuskan, atau minta ukur ulang). */
  async verifikasiUkur(user: AuthUser, idKasus: string, dto: VerifikasiUkurDto) {
    await this.db.transaction(async (client) => {
      const kasus = await this.kunciKasusUntukKonsulen(client, idKasus, user);
      if (kasus.status !== 'dalam_telaah') {
        throw new ConflictException({
          kode: 'STATUS_TIDAK_VALID',
          pesan: `Verifikasi hanya dapat dilakukan saat kasus berstatus Dalam Telaah (status saat ini: ${STATUS_KASUS_LABEL[kasus.status] ?? kasus.status}).`,
        });
      }
      const verifikasi = await client.query<{ id_verifikasi: string }>(
        `INSERT INTO verifikasi_ukur (id_kasus, id_konsulen, status, catatan)
         VALUES ($1, $2, $3, $4)
         RETURNING id_verifikasi`,
        [idKasus, user.id, dto.status, dto.catatan?.trim() || null],
      );
      const idVerifikasi = verifikasi.rows[0].id_verifikasi;
      if (dto.status === 'valid') {
        await client.query(
          `UPDATE kasus_eskalasi SET status = 'siap_diputuskan' WHERE id_kasus = $1`,
          [idKasus],
        );
        await this.notifications.kirim(
          {
            idPengguna: kasus.id_kader,
            idKasus,
            jenis: 'info',
            judul: `Hasil ukur ${kasus.kode} dinyatakan valid`,
            isi: `${user.nama} menyatakan hasil ukur ${kasus.nama_anak} valid. Kasus siap diputuskan.`,
            tautan: `/kader/eskalasi/status/${idKasus}`,
            kunciDedupe: `verifikasi_valid:${idKasus}:${idVerifikasi}`,
          },
          client,
        );
      } else {
        await client.query(
          `UPDATE kasus_eskalasi SET status = 'menunggu_ukur_ulang' WHERE id_kasus = $1`,
          [idKasus],
        );
        await this.notifications.kirim(
          {
            idPengguna: kasus.id_kader,
            idKasus,
            jenis: 'ukur_ulang',
            judul: `Konsulen meminta ukur ulang (${kasus.kode})`,
            isi: `Catat kunjungan baru untuk ${kasus.nama_anak}, lalu kasus kembali ke Konsulen.`,
            tautan: `/kader/eskalasi/status/${idKasus}`,
            kunciDedupe: `ukur_ulang:${idKasus}:${idVerifikasi}`,
          },
          client,
        );
      }
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'verifikasi_ukur',
        objek: 'kasus_eskalasi',
        idObjek: idKasus,
        detail: { kode: kasus.kode, status: dto.status },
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
      id_posyandu: string;
      nama_anak: string;
    }>(
      `SELECT ke.id_kasus, ke.kode, ke.status::text AS status, ke.id_anak, ke.id_kader,
              a.id_posyandu, a.nama AS nama_anak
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

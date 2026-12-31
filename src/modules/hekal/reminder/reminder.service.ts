import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../core/database/database.service';
import { AuditService } from '../../../core/audit/audit.service';
import { NotificationsService } from '../../../core/notifications/notifications.service';
import { EmailService } from '../../../core/email/email.service';
import { addDays, todayString } from '../../../core/common/date.util';
import type { AuthUser } from '../../../core/auth/auth.types';
import type { SimpanReminderDto } from './dto/simpan-reminder.dto';

export interface PenerimaReminder {
  id: string;
  nama: string;
  email: string;
  kontak: string | null;
  namaAnak: string;
}

@Injectable()
export class ReminderService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly email: EmailService,
  ) {}

  private async ambilPenerima(idPosyandu: string): Promise<PenerimaReminder[]> {
    const hasil = await this.db.query<PenerimaReminder>(
      `SELECT DISTINCT ON (p.id_pengguna)
              p.id_pengguna AS id, p.nama, p.email, ot.kontak, a.nama AS "namaAnak"
         FROM anak a
         JOIN pengguna p ON p.id_pengguna = a.id_wali
         LEFT JOIN orang_tua ot ON ot.id_pengguna = p.id_pengguna
        WHERE a.id_posyandu = $1
          AND a.id_wali IS NOT NULL
          AND (SELECT c.status::text FROM consent c
                WHERE c.id_anak = a.id_anak
                ORDER BY c.dibuat_pada DESC LIMIT 1) = 'aktif'
          AND (SELECT COALESCE(c.lingkup, ARRAY['pemrosesan_data','telaah_konsulen','rekomendasi_gizi','pengingat_kunjungan']) @> ARRAY['pengingat_kunjungan']
                 FROM consent c
                WHERE c.id_anak = a.id_anak
                ORDER BY c.dibuat_pada DESC LIMIT 1)
        ORDER BY p.id_pengguna, a.nama`,
      [idPosyandu],
    );
    return hasil.rows;
  }

  async ambil(user: AuthUser) {
    const idPosyandu = user.idPosyandu as string;
    const [posyandu, reminder, penerima] = await Promise.all([
      this.db.query<{ id: string; nama: string; alamat: string | null; kota: string | null }>(
        `SELECT id_posyandu AS id, nama, alamat, kota FROM posyandu WHERE id_posyandu = $1`,
        [idPosyandu],
      ),
      this.db.query<{
        id_reminder: string;
        tanggal_posyandu: string;
        jam: string | null;
        kanal_email: boolean;
        aktif: boolean;
      }>(
        `SELECT id_reminder, tanggal_posyandu::text AS tanggal_posyandu,
                to_char(jam, 'HH24:MI') AS jam, kanal_email, aktif
           FROM reminder
          WHERE id_posyandu = $1 AND aktif = true
          ORDER BY diperbarui_pada DESC
          LIMIT 1`,
        [idPosyandu],
      ),
      this.ambilPenerima(idPosyandu),
    ]);
    const rem = reminder.rows[0];
    return {
      posyandu: posyandu.rows[0] ?? null,
      reminder: rem
        ? {
            id: rem.id_reminder,
            tanggalPosyandu: rem.tanggal_posyandu,
            jam: rem.jam ?? '08:00',
            kanalEmail: rem.kanal_email,
            aktif: rem.aktif,
            h3: { tanggal: addDays(rem.tanggal_posyandu, -3), jam: '08.00' },
            h0: { tanggal: rem.tanggal_posyandu, jam: '06.30' },
            jumlahPenerima: penerima.length,
            penerima,
          }
        : null,
    };
  }

  async simpan(user: AuthUser, dto: SimpanReminderDto) {
    const hariIni = todayString();
    if (dto.tanggalPosyandu < hariIni) {
      throw new BadRequestException('Tanggal Posyandu tidak boleh sebelum hari ini.');
    }
    const jam = dto.jam ?? '08:00';
    const idPosyandu = user.idPosyandu as string;
    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE reminder SET aktif = false, diperbarui_pada = now()
          WHERE id_posyandu = $1 AND aktif = true`,
        [idPosyandu],
      );
      await client.query(
        `INSERT INTO reminder (id_posyandu, tanggal_posyandu, jam, kanal_email, aktif, dibuat_oleh)
         VALUES ($1, $2, $3::time, $4, true, $5)`,
        [idPosyandu, dto.tanggalPosyandu, jam, dto.kanalEmail, user.id],
      );
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'simpan_reminder',
        objek: 'reminder',
        detail: { tanggalPosyandu: dto.tanggalPosyandu, jam, kanalEmail: dto.kanalEmail },
      });
    });
    return this.ambil(user);
  }

  /**
   * UC-07/UC-09: kirim pengingat jatuh tempo H-3 dan H-0 (idempoten via kunci_dedupe).
   * Dipanggil oleh endpoint tugas internal (Vercel Cron / manual).
   */
  async kirimPengingatJatuhTempo() {
    const today = todayString();
    const tanggalH3 = addDays(today, 3);
    const reminders = await this.db.query<{
      id_reminder: string;
      id_posyandu: string;
      nama_posyandu: string;
      tanggal_posyandu: string;
      jam: string | null;
      kanal_email: boolean;
    }>(
      `SELECT r.id_reminder, r.id_posyandu, p.nama AS nama_posyandu,
              r.tanggal_posyandu::text AS tanggal_posyandu,
              to_char(r.jam, 'HH24:MI') AS jam, r.kanal_email
         FROM reminder r
         JOIN posyandu p ON p.id_posyandu = r.id_posyandu
        WHERE r.aktif = true AND r.tanggal_posyandu = ANY($1::date[])`,
      [[tanggalH3, today]],
    );

    let dibuat = 0;
    for (const rem of reminders.rows) {
      const penerima = await this.ambilPenerima(rem.id_posyandu);
      const jamTeks = (rem.jam ?? '08:00').replace(':', '.');
      if (rem.tanggal_posyandu === tanggalH3) {
        for (const wali of penerima) {
          const terkirim = await this.notifications.kirim({
            idPengguna: wali.id,
            jenis: 'pengingat_kunjungan',
            judul: 'Pengingat kunjungan Posyandu (H-3)',
            isi: `Jadwal Posyandu ${rem.tanggal_posyandu} pukul ${jamTeks} di ${rem.nama_posyandu}. Bawa buku KIA.`,
            tautan: '/wali/notifikasi',
            kunciDedupe: `reminder_h3:${rem.id_reminder}:${wali.id}`,
          });
          if (terkirim) dibuat += 1;
          if (rem.kanal_email) {
            await this.email.kirim({
              to: wali.email,
              subject: `Pengingat Posyandu H-3 — ${rem.nama_posyandu}`,
              text: `Halo ${wali.nama}, jadwal Posyandu untuk ${wali.namaAnak} adalah ${rem.tanggal_posyandu} pukul ${jamTeks} di ${rem.nama_posyandu}.`,
            });
          }
        }
      } else if (rem.tanggal_posyandu === today) {
        for (const wali of penerima) {
          const anak = await this.db.query<{ id_anak: string; nama: string }>(
            `SELECT a.id_anak, a.nama FROM anak a
              WHERE a.id_wali = $1 AND a.id_posyandu = $2
                AND (SELECT c.status::text FROM consent c
                      WHERE c.id_anak = a.id_anak
                      ORDER BY c.dibuat_pada DESC LIMIT 1) = 'aktif'
                AND (SELECT COALESCE(c.lingkup, ARRAY['pemrosesan_data','telaah_konsulen','rekomendasi_gizi','pengingat_kunjungan']) @> ARRAY['pengingat_kunjungan']
                       FROM consent c
                      WHERE c.id_anak = a.id_anak
                      ORDER BY c.dibuat_pada DESC LIMIT 1)`,
            [wali.id, rem.id_posyandu],
          );
          for (const a of anak.rows) {
            const sudah = await this.db.query(
              `SELECT 1 FROM kunjungan WHERE id_anak = $1 AND tanggal_ukur = $2 LIMIT 1`,
              [a.id_anak, today],
            );
            if (sudah.rows.length > 0) continue;
            const terkirim = await this.notifications.kirim({
              idPengguna: wali.id,
              jenis: 'pengingat_kunjungan',
              judul: 'Hari ini jadwal Posyandu',
              isi: `Posyandu ${rem.nama_posyandu} pukul ${jamTeks}. Timbang dan ukur ${a.nama} hari ini.`,
              tautan: '/wali/notifikasi',
              kunciDedupe: `reminder_h0:${rem.id_reminder}:${a.id_anak}`,
            });
            if (terkirim) dibuat += 1;
            if (rem.kanal_email) {
              await this.email.kirim({
                to: wali.email,
                subject: `Hari ini jadwal Posyandu — ${rem.nama_posyandu}`,
                text: `Halo ${wali.nama}, hari ini ${a.nama} dijadwalkan di ${rem.nama_posyandu} pukul ${jamTeks}.`,
              });
            }
          }
        }
      }
    }
    return { diperiksa: reminders.rows.length, notifikasiDibuat: dibuat };
  }
}

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../../core/database/database.service';
import { AuditService } from '../../../core/audit/audit.service';
import { NotificationsService } from '../../../core/notifications/notifications.service';
import { ChildrenService } from '../../azka/anak/children.service';
import type { ConsentRingkas } from '../../azka/anak/children.service';
import { ZscoreService } from '../../ridho/zscore/zscore.service';
import { STATUS_KASUS_LABEL, STATUS_ANAK_LABEL } from '../../../core/common/status';
import { diffDays, todayString } from '../../../core/common/date.util';
import type { AuthUser } from '../../../core/auth/auth.types';
import type { AksiConsentDto } from './dto/consent.dto';
import {
  KATALOG_CONSENT,
  KODE_CONSENT_WAJIB,
  normalisasiLingkup,
  SEMUA_KODE_CONSENT,
} from '../../azka/anak/consent-katalog';

function profilLengkap(alergi: string | null, preferensi: string | null, anggaran: number | null): boolean {
  return Boolean(alergi && alergi.trim() && preferensi && preferensi.trim() && anggaran !== null);
}

@Injectable()
export class WaliService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly children: ChildrenService,
    private readonly notifications: NotificationsService,
    private readonly zscore: ZscoreService,
  ) {}

  /** SD-09 / UC-08: satu endpoint dashboard wali (scoped ke anak sendiri). */
  async dashboard(user: AuthUser, idAnak: string) {
    const hariIni = todayString();
    const anak = await this.children.wajibAnakMilikWali(idAnak, user.id, hariIni);
    const consent = await this.children.consentTerkini(idAnak);
    const riwayatConsent = await this.children.riwayatConsent(idAnak);

    const rincianConsent = await this.children.rincianConsent(idAnak);
    const lingkupAktif = {
      pemrosesan_data: this.children.punyaLingkup(consent, 'pemrosesan_data'),
      telaah_konsulen: this.children.punyaLingkup(consent, 'telaah_konsulen'),
      rekomendasi_gizi: this.children.punyaLingkup(consent, 'rekomendasi_gizi'),
      pengingat_kunjungan: this.children.punyaLingkup(consent, 'pengingat_kunjungan'),
    };

    if (!consent || consent.status !== 'aktif') {
      return {
        anak,
        consent,
        riwayatConsent,
        rincianConsent,
        lingkupAktif,
        aksesTerbatas: true,
        hasil: null,
        kunjungan: null,
        riwayat: [],
        grafik: null,
        rekomendasi: [],
        keputusan: null,
        kasusAktif: null,
        reminder: null,
        pesanKader: null,
        hariIni,
      };
    }

    const riwayat = await this.children.riwayatKunjungan(anak.id);
    const kunjungan = riwayat[riwayat.length - 1] ?? null;
    const hasil = kunjungan
      ? {
          versiTabel: kunjungan.versiTabel,
          alert: kunjungan.alert,
          alertLabel: kunjungan.alertLabel,
          kalimat: kunjungan.kalimat,
          langkahBerikutnya: kunjungan.langkahBerikutnya,
          zBbu: kunjungan.indeks[0].z,
          zTbu: kunjungan.indeks[1].z,
          zBbtb: kunjungan.indeks[2].z,
          indeks: kunjungan.indeks,
        }
      : null;

    const grafik = await this.zscore.grafikLengkap(
      anak.jenisKelamin,
      riwayat.map((k) => {
        const usiaHari = diffDays(anak.tanggalLahir, k.tanggalUkur);
        return {
          tanggalUkur: k.tanggalUkur,
          beratKg: k.beratKg,
          tinggiCm: k.tinggiCm,
          usiaHari,
          zBbu: k.indeks[0].z,
          zTbu: k.indeks[1].z,
          zBbtb: k.indeks[2].z,
          statusBbu: k.indeks[0].status as 'ok' | 'warn' | 'danger' | 'over',
          statusTbu: k.indeks[1].status as 'ok' | 'warn' | 'danger' | 'over',
          statusBbtb: k.indeks[2].status as 'ok' | 'warn' | 'danger' | 'over',
        };
      }),
    );

    const rekomendasiRows = lingkupAktif.rekomendasi_gizi
      ? await this.db.query<{
      id_rekomendasi: string;
      id_kunjungan: string | null;
      isi: string;
      sangkalan: string | null;
      pesan_kader: string | null;
      waktu_validasi: string | null;
      nama_validator: string | null;
      id_pembuat: string | null;
      nama_pembuat: string | null;
      dibuat_pada: string;
    }>(
      `SELECT r.id_rekomendasi, r.id_kunjungan, r.isi, r.sangkalan, r.pesan_kader,
              r.waktu_validasi::text AS waktu_validasi, v.nama AS nama_validator,
              r.id_pembuat, pk.nama AS nama_pembuat, r.dibuat_pada::text AS dibuat_pada
         FROM rekomendasi r
         LEFT JOIN pengguna v ON v.id_pengguna = r.id_validator
         LEFT JOIN pengguna pk ON pk.id_pengguna = r.id_pembuat
        WHERE r.id_anak = $1 AND r.status = 'terbit'
        ORDER BY r.dibuat_pada DESC`,
      [anak.id],
    )
      : { rows: [] as never[] };
    const rekomendasi = [];
    for (const r of rekomendasiRows.rows) {
      const menuRows = await this.db.query<{
        id_menu: string;
        waktu_makan: string | null;
        nama: string | null;
        total_biaya: number;
        alasan_gizi: string | null;
      }>(
        `SELECT id_menu, waktu_makan, nama, total_biaya, alasan_gizi
           FROM menu WHERE id_rekomendasi = $1
          ORDER BY CASE waktu_makan WHEN 'pagi' THEN 1 WHEN 'siang' THEN 2 WHEN 'malam' THEN 3 ELSE 4 END`,
        [r.id_rekomendasi],
      );
      const menu = [];
      for (const m of menuRows.rows) {
        const bahan = await this.db.query<{ id_bahan: string; nama: string; harga: number }>(
          `SELECT b.id_bahan, b.nama, b.harga
             FROM menu_bahan mb JOIN bahan_makanan b ON b.id_bahan = mb.id_bahan
            WHERE mb.id_menu = $1`,
          [m.id_menu],
        );
        menu.push({
          id: m.id_menu,
          waktuMakan: m.waktu_makan,
          nama: m.nama,
          totalBiaya: m.total_biaya,
          alasanGizi: m.alasan_gizi,
          bahan: bahan.rows.map((b) => ({ id: b.id_bahan, nama: b.nama, harga: b.harga })),
        });
      }
      rekomendasi.push({
        id: r.id_rekomendasi,
        idKunjungan: r.id_kunjungan,
        isi: r.isi,
        sangkalan: r.sangkalan,
        pesanKader: r.pesan_kader,
        waktuValidasi: r.waktu_validasi,
        validator: r.nama_validator,
        penulis: r.nama_pembuat,
        dibuatPada: r.dibuat_pada,
        menu,
        totalBiaya: menu.reduce((sum, m) => sum + m.totalBiaya, 0),
      });
    }

    const keputusanRows = lingkupAktif.telaah_konsulen
      ? await this.db.query<{
      id_kasus: string;
      kode: string;
      jenis: string;
      alasan: string;
      instruksi: string | null;
      waktu: string;
      nama_konsulen: string | null;
      nomor_sip: string | null;
      id_dokumen: string | null;
      nomor_dokumen: string | null;
      tanggal_dokumen: string | null;
      tujuan: string | null;
    }>(
      `SELECT ke.id_kasus, ke.kode, kr.jenis, kr.alasan, kr.instruksi, kr.waktu::text AS waktu,
              p.nama AS nama_konsulen, ks.nomor_sip,
              d.id_dokumen, d.nomor AS nomor_dokumen, d.tanggal::text AS tanggal_dokumen, d.tujuan
         FROM kasus_eskalasi ke
         JOIN keputusan_rujuk kr ON kr.id_kasus = ke.id_kasus
         LEFT JOIN pengguna p ON p.id_pengguna = kr.id_konsulen
         LEFT JOIN konsulen ks ON ks.id_pengguna = kr.id_konsulen
         LEFT JOIN dokumen_rujukan d ON d.id_keputusan = kr.id_keputusan
        WHERE ke.id_anak = $1
        ORDER BY kr.waktu DESC
        LIMIT 1`,
      [anak.id],
    )
      : { rows: [] as never[] };
    const k = keputusanRows.rows[0];
    const keputusan = k
      ? {
          idKasus: k.id_kasus,
          kode: k.kode,
          jenis: k.jenis,
          jenisLabel: k.jenis === 'rujuk_dsa' ? 'Rujuk ke DSA' : 'Tangani di Posyandu',
          alasan: k.alasan,
          instruksi: k.instruksi,
          waktu: k.waktu,
          konsulen: { nama: k.nama_konsulen, nomorSip: k.nomor_sip },
          dokumen: k.id_dokumen
            ? {
                id: k.id_dokumen,
                nomor: k.nomor_dokumen as string,
                tanggal: k.tanggal_dokumen as string,
                tujuan: k.tujuan as string,
              }
            : null,
        }
      : null;

    const kasusAktifRows = lingkupAktif.telaah_konsulen
      ? await this.db.query<{ id_kasus: string; kode: string; status: string }>(
          `SELECT id_kasus, kode, status::text AS status
             FROM kasus_eskalasi
            WHERE id_anak = $1 AND status NOT IN ('selesai', 'ditolak')
            ORDER BY diajukan_pada DESC LIMIT 1`,
          [anak.id],
        )
      : { rows: [] as { id_kasus: string; kode: string; status: string }[] };
    const kasusAktifRow = kasusAktifRows.rows[0];
    const kasusAktif = kasusAktifRow
      ? {
          id: kasusAktifRow.id_kasus,
          kode: kasusAktifRow.kode,
          status: kasusAktifRow.status,
          statusLabel: STATUS_KASUS_LABEL[kasusAktifRow.status] ?? kasusAktifRow.status,
        }
      : null;

    const reminderRows = await this.db.query<{ tanggal_posyandu: string; jam: string | null }>(
      `SELECT tanggal_posyandu::text AS tanggal_posyandu, to_char(jam, 'HH24:MI') AS jam
         FROM reminder
        WHERE id_posyandu = $1 AND aktif = true
        ORDER BY diperbarui_pada DESC LIMIT 1`,
      [anak.idPosyandu],
    );
    const reminder = reminderRows.rows[0]
      ? { tanggalPosyandu: reminderRows.rows[0].tanggal_posyandu, jam: reminderRows.rows[0].jam ?? '08:00' }
      : null;

    const terbaru = rekomendasi[0];
    const pesanKader = terbaru?.pesanKader
      ? {
          pesan: terbaru.pesanKader,
          namaKader: terbaru.penulis,
          dibuatPada: terbaru.dibuatPada,
        }
      : null;

    return {
      anak: { ...anak, statusLabel: STATUS_ANAK_LABEL[anak.status] ?? anak.status },
      consent,
      riwayatConsent,
      rincianConsent,
      lingkupAktif,
      aksesTerbatas: false,
      hasil,
      kunjungan,
      riwayat: [...riwayat].reverse(),
      grafik,
      rekomendasi,
      keputusan,
      kasusAktif,
      reminder,
      pesanKader,
      hariIni,
    };
  }

  /** UC-03: Wali memberi, mencabut, mengajukan hapus data, atau membatalkan hapus data. */
  async aksiConsent(user: AuthUser, idAnak: string, dto: AksiConsentDto) {
    const hariIni = todayString();
    const anak = await this.children.wajibAnakMilikWali(idAnak, user.id, hariIni);
    const terkini = await this.children.consentTerkini(idAnak);
    const idKader = await this.kaderAnak(idAnak);
    const alasan = dto.alasan?.trim() || null;
    const lingkupLama = this.children.lingkupKonsent(terkini);

    const hasil = await this.db.transaction(async (client) => {
      const statusLama = terkini?.status ?? 'menunggu';
      let statusBaruAnak = anak.status;
      let statusConsentBaru: string;
      let waktuDiberikan: string | null = null;
      let waktuDicabut: string | null = null;
      let lingkupBaru: string[];

      if (dto.aksi === 'setuju') {
        if (statusLama !== 'menunggu' && statusLama !== 'dicabut' && statusLama !== 'aktif') {
          throw new ConflictException('Consent sedang diajukan hapus data. Batalkan permintaan hapus terlebih dahulu.');
        }
        const diminta = normalisasiLingkup(dto.lingkup);
        if (diminta.length === 0) {
          throw new BadRequestException('Pilih minimal satu lingkup consent yang disetujui.');
        }
        const kurangWajib = KODE_CONSENT_WAJIB.filter((kode) => !diminta.includes(kode));
        if (kurangWajib.length > 0) {
          const judul = KATALOG_CONSENT.filter((k) => kurangWajib.includes(k.kode))
            .map((k) => k.judul)
            .join(', ');
          throw new BadRequestException(
            `Lingkup wajib belum disetujui: ${judul}. Data pertumbuhan dan telaah Konsulen wajib disetujui agar anak dapat dipantau.`,
          );
        }
        lingkupBaru = diminta;
        statusConsentBaru = 'aktif';
        if (statusLama === 'aktif') {
          statusBaruAnak = anak.status;
        } else {
          statusBaruAnak = profilLengkap(anak.alergi, anak.preferensi, anak.anggaranHarian)
            ? 'aktif'
            : 'menunggu_profil';
        }
      } else if (dto.aksi === 'cabut') {
        if (statusLama !== 'aktif') {
          throw new ConflictException('Hanya consent aktif yang dapat dicabut.');
        }
        statusConsentBaru = 'dicabut';
        statusBaruAnak = 'ditangguhkan';
        lingkupBaru = lingkupLama;
      } else if (dto.aksi === 'ajukan_hapus') {
        if (statusLama !== 'aktif' && statusLama !== 'dicabut') {
          throw new ConflictException('Permintaan hapus data hanya dapat diajukan saat consent aktif atau dicabut.');
        }
        statusConsentBaru = 'diajukan_hapus';
        statusBaruAnak = 'ditangguhkan';
        lingkupBaru = lingkupLama;
      } else {
        if (statusLama !== 'diajukan_hapus') {
          throw new ConflictException('Tidak ada permintaan hapus data yang sedang berjalan.');
        }
        const sebelumnya = await client.query<{ status: string }>(
          `SELECT status::text AS status FROM consent
            WHERE id_anak = $1 AND status <> 'diajukan_hapus'
            ORDER BY dibuat_pada DESC LIMIT 1`,
          [idAnak],
        );
        const statusSebelum = sebelumnya.rows[0]?.status ?? 'dicabut';
        statusConsentBaru = statusSebelum;
        lingkupBaru = lingkupLama.length > 0 ? lingkupLama : [...SEMUA_KODE_CONSENT];
        if (statusSebelum === 'aktif') {
          statusBaruAnak = profilLengkap(anak.alergi, anak.preferensi, anak.anggaranHarian)
            ? 'aktif'
            : 'menunggu_profil';
        } else {
          statusBaruAnak = 'ditangguhkan';
        }
      }

      if (dto.aksi === 'setuju') {
        waktuDiberikan = new Date().toISOString();
      } else if (dto.aksi === 'cabut') {
        waktuDicabut = new Date().toISOString();
      }

      await client.query(
        `INSERT INTO consent (id_anak, id_wali, jenis, status, waktu_diberikan, waktu_dicabut, keterangan, lingkup)
         VALUES ($1, $2, 'pemrosesan_data', $3::status_consent, $4, $5, $6, $7::text[])`,
        [idAnak, user.id, statusConsentBaru, waktuDiberikan, waktuDicabut, alasan, lingkupBaru],
      );
      await client.query(`UPDATE anak SET status = $2 WHERE id_anak = $1`, [idAnak, statusBaruAnak]);

      if (idKader) {
        const mapJenis: Record<string, 'consent_aktif' | 'consent_dicabut' | 'permintaan_hapus' | 'info'> = {
          setuju: 'consent_aktif',
          cabut: 'consent_dicabut',
          ajukan_hapus: 'permintaan_hapus',
          batalkan_hapus: 'info',
        };
        const mapJudul: Record<string, string> = {
          setuju: `Consent ${anak.nama} aktif`,
          cabut: `Consent ${anak.nama} dicabut`,
          ajukan_hapus: `Permintaan hapus data ${anak.nama}`,
          batalkan_hapus: `Permintaan hapus data ${anak.nama} dibatalkan`,
        };
        const mapTautan: Record<string, string> = {
          setuju: `/kader/anak/${idAnak}`,
          cabut: `/kader/anak/${idAnak}`,
          ajukan_hapus: `/kader/anak/${idAnak}`,
          batalkan_hapus: `/kader/anak/${idAnak}`,
        };
        await this.notifications.kirim(
          {
            idPengguna: idKader,
            jenis: mapJenis[dto.aksi],
            judul: mapJudul[dto.aksi],
            isi: `${user.nama} (Wali) ${dto.aksi === 'setuju' ? 'menyetujui' : dto.aksi === 'cabut' ? 'mencabut' : dto.aksi === 'ajukan_hapus' ? 'mengajukan hapus data' : 'membatalkan permintaan hapus'} untuk ${anak.nama}.${dto.aksi === 'setuju' ? ` Lingkup: ${KATALOG_CONSENT.filter((k) => lingkupBaru.includes(k.kode)).map((k) => k.judul).join(', ')}.` : ''}${alasan ? ` Catatan: ${alasan}` : ''}`,
            tautan: mapTautan[dto.aksi],
            kunciDedupe: null,
          },
          client,
        );
      }

      const mapAudit: Record<string, string> = {
        setuju: 'beri_consent',
        cabut: 'cabut_consent',
        ajukan_hapus: 'ajukan_hapus_data',
        batalkan_hapus: 'batalkan_hapus_data',
      };
      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: mapAudit[dto.aksi],
        objek: 'anak',
        idObjek: idAnak,
        detail: { statusConsent: statusConsentBaru, statusAnak: statusBaruAnak, lingkup: lingkupBaru },
      });

      return { statusAnak: statusBaruAnak };
    });

    return {
      consent: await this.children.consentTerkini(idAnak),
      riwayat: await this.children.riwayatConsent(idAnak),
      katalog: KATALOG_CONSENT,
      rincian: await this.children.rincianConsent(idAnak),
      statusAnak: hasil.statusAnak,
    };
  }

  private async kaderAnak(idAnak: string): Promise<string | null> {
    const hasil = await this.db.query<{ id_kader: string | null }>(
      `SELECT k.id_kader
         FROM kunjungan k
        WHERE k.id_anak = $1 AND k.id_kader IS NOT NULL
        ORDER BY k.tanggal_ukur DESC, k.dibuat_pada DESC
        LIMIT 1`,
      [idAnak],
    );
    if (hasil.rows[0]?.id_kader) return hasil.rows[0].id_kader;
    const anak = await this.db.query<{ id_posyandu: string }>(
      `SELECT id_posyandu FROM anak WHERE id_anak = $1`,
      [idAnak],
    );
    if (!anak.rows[0]) return null;
    const kader = await this.db.query<{ id_pengguna: string }>(
      `SELECT k.id_pengguna FROM kader k JOIN pengguna p ON p.id_pengguna = k.id_pengguna WHERE k.id_posyandu = $1 AND k.status = 'aktif' AND p.aktif = true LIMIT 1`,
      [anak.rows[0].id_posyandu],
    );
    return kader.rows[0]?.id_pengguna ?? null;
  }
}

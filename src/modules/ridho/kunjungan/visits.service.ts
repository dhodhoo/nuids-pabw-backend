import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../../core/database/database.service';
import { AuditService } from '../../../core/audit/audit.service';
import { ChildrenService } from '../../azka/anak/children.service';
import { NotificationsService } from '../../../core/notifications/notifications.service';
import { ZscoreService } from '../zscore/zscore.service';
import { todayString } from '../../../core/common/date.util';
import type { SimpanKunjunganDto } from './dto/simpan-kunjungan.dto';
import type { HasilZScore } from '../zscore/zscore.types';
import type { AuthUser } from '../../../core/auth/auth.types';

// Batas wajar perubahan antar kunjungan (dipakai untuk deteksi nilai janggal, UC-04 A1).
const BATAS_TURUN_BERAT_KG = 1.0;
const BATAS_NAIK_BERAT_KG = 3.0;
const BATAS_TURUN_TINGGI_CM = 1.0;
const BATAS_NAIK_TINGGI_CM = 4.0;

export interface NilaiJanggal {
  kode: string;
  pesan: string;
}

interface HasilSimpan {
  kunjungan: {
    id: string;
    idAnak: string;
    tanggalUkur: string;
    beratKg: number;
    tinggiCm: number;
    caraUkur: string;
    kondisi: string | null;
    catatan: string | null;
  };
  hasil: HasilZScore;
  nilaiJanggal: NilaiJanggal[];
  butuhKonfirmasi: boolean;
  perluEskalasi: boolean;
  masukPemantauan: boolean;
  kunjunganUlangUntukKasus: { id: string; kode: string } | null;
}

@Injectable()
export class VisitsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly children: ChildrenService,
    private readonly zscore: ZscoreService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Pra-cek nilai janggal sebelum disimpan (dipakai juga oleh UI langkah 3). */
  async cekJanggal(idAnak: string, idPosyandu: string | null, beratKg: number, tinggiCm: number) {
    const hariIni = todayString();
    const anak = await this.children.wajibAnak(idAnak, idPosyandu, hariIni);
    if (anak.status !== 'aktif') {
      throw new BadRequestException(
        'Status anak belum Aktif (consent belum aktif atau profil belum lengkap). Lengkapi data anak terlebih dahulu.',
      );
    }
    const riwayat = await this.children.riwayatKunjungan(idAnak);
    const terakhir = riwayat[riwayat.length - 1] ?? null;
    const nilaiJanggal = this.deteksiJanggal(terakhir, beratKg, tinggiCm);
    return { anak, kunjunganTerakhir: terakhir, nilaiJanggal };
  }

  /** Simpan kunjungan + hitung z-score + tetapkan Growth Alert (UC-04). */
  async simpan(user: AuthUser, dto: SimpanKunjunganDto): Promise<HasilSimpan> {
    const hariIni = todayString();
    if (dto.tanggalUkur > hariIni) {
      throw new BadRequestException('Tanggal ukur tidak boleh melewati hari ini.');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.tanggalUkur)) {
      throw new BadRequestException('Format tanggal ukur harus YYYY-MM-DD.');
    }

    const anak = await this.children.wajibAnak(dto.idAnak, user.idPosyandu, hariIni);
    if (anak.status !== 'aktif') {
      throw new BadRequestException(
        'Status anak belum Aktif (consent belum aktif atau profil belum lengkap). Data kunjungan belum dapat disimpan.',
      );
    }

    const riwayat = await this.children.riwayatKunjungan(anak.id);
    const terakhir = riwayat[riwayat.length - 1] ?? null;
    const nilaiJanggal = this.deteksiJanggal(terakhir, dto.beratKg, dto.tinggiCm);

    if (nilaiJanggal.length > 0 && !dto.konfirmasiJanggal) {
      // Kader harus mengoreksi atau mengonfirmasi (UC-04 A1).
      return {
        kunjungan: {
          id: '',
          idAnak: anak.id,
          tanggalUkur: dto.tanggalUkur,
          beratKg: dto.beratKg,
          tinggiCm: dto.tinggiCm,
          caraUkur: dto.caraUkur,
          kondisi: dto.kondisi ?? null,
          catatan: dto.catatan ?? null,
        },
        hasil: null as unknown as HasilZScore,
        nilaiJanggal,
        butuhKonfirmasi: true,
        perluEskalasi: false,
        masukPemantauan: false,
        kunjunganUlangUntukKasus: null,
      };
    }

    // Hitung z-score (target NFR-06: < 1 detik; dilakukan sebelum transaksi DB).
    const hasil = await this.zscore.hitung({
      jenisKelamin: anak.jenisKelamin,
      tanggalLahir: anak.tanggalLahir,
      tanggalUkur: dto.tanggalUkur,
      beratKg: dto.beratKg,
      tinggiCm: dto.tinggiCm,
      caraUkur: dto.caraUkur,
      username: user.nama,
    });

    const tersimpan = await this.db.transaction(async (client) => {
      // Duplikat: kunjungan dengan tanggal & berat & tinggi sama persis (cegah input ganda).
      const duplikat = await client.query(
        `SELECT id_kunjungan FROM kunjungan
          WHERE id_anak = $1 AND tanggal_ukur = $2 AND berat_kg = $3 AND tinggi_cm = $4`,
        [anak.id, dto.tanggalUkur, dto.beratKg, dto.tinggiCm],
      );
      if (duplikat.rows.length > 0) {
        throw new ConflictException(
          'Kunjungan dengan tanggal dan hasil ukur yang sama sudah tercatat. Periksa kembali data sebelum menyimpan.',
        );
      }

      const kunjungan = await client.query<{ id_kunjungan: string }>(
        `INSERT INTO kunjungan
           (id_anak, tanggal_ukur, berat_kg, tinggi_cm, cara_ukur, kondisi, catatan, id_kader, nilai_dikonfirmasi)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id_kunjungan`,
        [
          anak.id,
          dto.tanggalUkur,
          dto.beratKg,
          dto.tinggiCm,
          dto.caraUkur,
          dto.kondisi ?? null,
          dto.catatan ?? null,
          user.id,
          nilaiJanggal.length > 0 && Boolean(dto.konfirmasiJanggal),
        ],
      );
      const idKunjungan = kunjungan.rows[0].id_kunjungan;

      await client.query(
        `INSERT INTO hasil_gizi
           (id_kunjungan, id_versi_tabel, z_bbu, z_tbu, z_bbtb,
            kategori_bbu, kategori_tbu, kategori_bbtb,
            status_bbu, status_tbu, status_bbtb, alert)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          idKunjungan,
          hasil.versiTabel,
          hasil.zBbu,
          hasil.zTbu,
          hasil.zBbtb,
          hasil.kategoriBbu,
          hasil.kategoriTbu,
          hasil.kategoriBbtb,
          hasil.statusBbu,
          hasil.statusTbu,
          hasil.statusBbtb,
          hasil.alert,
        ],
      );

      // Perubahan alergi/preferensi/anggaran (bila diisi) ikut tersimpan di profil anak.
      await client.query(
        `UPDATE anak
            SET alergi = COALESCE($2, alergi),
                preferensi = COALESCE($3, preferensi),
                anggaran_harian = COALESCE($4, anggaran_harian)
          WHERE id_anak = $1`,
        [anak.id, dto.alergi ?? null, dto.preferensi ?? null, dto.anggaranHarian ?? null],
      );

      // UC-12 A1: bila ada kasus yang menunggu ukur ulang, kunjungan baru
      // mengembalikan kasus ke Dalam Telaah dan memberi tahu Konsulen.
      let kunjunganUlang: { id: string; kode: string } | null = null;
      const kasusUlang = await client.query<{
        id_kasus: string;
        kode: string;
        id_konsulen: string | null;
        id_posyandu: string;
      }>(
        `SELECT ke.id_kasus, ke.kode, ke.id_konsulen, a.id_posyandu
           FROM kasus_eskalasi ke
           JOIN anak a ON a.id_anak = ke.id_anak
          WHERE ke.id_anak = $1 AND ke.status = 'menunggu_ukur_ulang'
          FOR UPDATE OF ke
          LIMIT 1`,
        [anak.id],
      );
      if (kasusUlang.rows.length > 0) {
        const kasus = kasusUlang.rows[0];
        await client.query(
          `UPDATE kasus_eskalasi
              SET status = 'dalam_telaah', id_kunjungan = $2
            WHERE id_kasus = $1`,
          [kasus.id_kasus, idKunjungan],
        );
        const penerima = kasus.id_konsulen
          ? [kasus.id_konsulen]
          : await this.notifications.idKonsulenPosyandu(kasus.id_posyandu);
        for (const idKonsulen of penerima) {
          await this.notifications.kirim(
            {
              idPengguna: idKonsulen,
              idKasus: kasus.id_kasus,
              jenis: 'data_tambahan',
              judul: `Kunjungan ulang dicatat (${kasus.kode})`,
              isi: `Kader ${user.nama} mencatat kunjungan baru untuk ${anak.nama}.`,
              tautan: `/konsulen/tinjauan?kasus=${kasus.id_kasus}`,
              kunciDedupe: `kunjungan_ulang:${kasus.id_kasus}:${idKunjungan}:${idKonsulen}`,
            },
            client,
          );
        }
        await this.audit.logInTransaction(client, {
          idPengguna: user.id,
          aksi: 'kunjungan_ulang_kasus',
          objek: 'kasus_eskalasi',
          idObjek: kasus.id_kasus,
          detail: { idKunjungan, kode: kasus.kode },
        });
        kunjunganUlang = { id: kasus.id_kasus, kode: kasus.kode };
      }

      await this.audit.logInTransaction(client, {
        idPengguna: user.id,
        aksi: 'catat_kunjungan',
        objek: 'kunjungan',
        idObjek: idKunjungan,
        detail: {
          idAnak: anak.id,
          tanggalUkur: dto.tanggalUkur,
          beratKg: dto.beratKg,
          tinggiCm: dto.tinggiCm,
          alert: hasil.alert,
          versiTabel: hasil.versiTabel,
          dikonfirmasi: nilaiJanggal.length > 0,
        },
      });

      return { idKunjungan, kunjunganUlang };
    });

    await this.audit.log({
      idPengguna: user.id,
      aksi: 'hitung_zscore',
      objek: 'hasil_gizi',
      idObjek: tersimpan.idKunjungan,
      detail: { alert: hasil.alert, versiTabel: hasil.versiTabel },
    });

    return {
      kunjungan: {
        id: tersimpan.idKunjungan,
        idAnak: anak.id,
        tanggalUkur: dto.tanggalUkur,
        beratKg: dto.beratKg,
        tinggiCm: dto.tinggiCm,
        caraUkur: dto.caraUkur,
        kondisi: dto.kondisi ?? null,
        catatan: dto.catatan ?? null,
      },
      hasil,
      nilaiJanggal,
      butuhKonfirmasi: false,
      perluEskalasi: hasil.alert === 'konsultasi',
      masukPemantauan: hasil.alert === 'pemantauan',
      kunjunganUlangUntukKasus: tersimpan.kunjunganUlang,
    };
  }

  /** Detail satu kunjungan + hasil gizi (untuk halaman hasil pertumbuhan). */
  async detailKunjungan(user: AuthUser, idKunjungan: string) {
    const hariIni = todayString();
    const hasil = await this.db.query<{
      id_kunjungan: string;
      id_anak: string;
      tanggal_ukur: string;
      berat_kg: number;
      tinggi_cm: number;
      cara_ukur: string;
      kondisi: string | null;
      catatan: string | null;
      id_posyandu: string;
    }>(
      `SELECT k.id_kunjungan, k.id_anak, k.tanggal_ukur::text AS tanggal_ukur, k.berat_kg, k.tinggi_cm,
              k.cara_ukur, k.kondisi, k.catatan, a.id_posyandu
         FROM kunjungan k
         JOIN anak a ON a.id_anak = k.id_anak
        WHERE k.id_kunjungan = $1`,
      [idKunjungan],
    );
    const baris = hasil.rows[0];
    if (!baris) throw new NotFoundException('Kunjungan tidak ditemukan.');

    if (user.peran === 'orang_tua') {
      const anak = await this.children.wajibAnakWaliAktif(baris.id_anak, user.id, hariIni);
      if (anak.id !== baris.id_anak) throw new NotFoundException('Kunjungan tidak ditemukan.');
    } else if (baris.id_posyandu !== user.idPosyandu) {
      throw new NotFoundException('Kunjungan tidak ditemukan di Posyandu Anda.');
    }

    const anak = await this.children.wajibAnak(baris.id_anak, baris.id_posyandu, hariIni);
    const riwayat = await this.children.riwayatKunjungan(baris.id_anak);
    const grafik = await this.zscore.grafikBbu(
      anak.jenisKelamin,
      riwayat.map((k) => ({
        tanggalUkur: k.tanggalUkur,
        beratKg: k.beratKg,
        usiaHari: Math.round(
          (new Date(k.tanggalUkur).getTime() - new Date(anak.tanggalLahir).getTime()) / 86_400_000,
        ),
      })),
    );

    await this.audit.log({
      idPengguna: user.id,
      aksi: 'lihat_hasil_pertumbuhan',
      objek: 'kunjungan',
      idObjek: idKunjungan,
      detail: { idAnak: baris.id_anak },
    });

    return { anak, kunjungan: baris, riwayat, grafik };
  }

  private deteksiJanggal(
    terakhir: { beratKg: number; tinggiCm: number; tanggalUkur: string } | null,
    beratKg: number,
    tinggiCm: number,
  ): NilaiJanggal[] {
    const hasil: NilaiJanggal[] = [];
    if (!terakhir) return hasil;

    const turunBerat = terakhir.beratKg - beratKg;
    const naikBerat = beratKg - terakhir.beratKg;
    const turunTinggi = terakhir.tinggiCm - tinggiCm;
    const naikTinggi = tinggiCm - terakhir.tinggiCm;

    if (turunBerat > BATAS_TURUN_BERAT_KG) {
      hasil.push({
        kode: 'berat_turun_drastis',
        pesan: `Berat turun ${turunBerat.toFixed(1)} kg dari kunjungan sebelumnya (${terakhir.beratKg} kg).`,
      });
    }
    if (naikBerat > BATAS_NAIK_BERAT_KG) {
      hasil.push({
        kode: 'berat_naik_drastis',
        pesan: `Berat naik ${naikBerat.toFixed(1)} kg dari kunjungan sebelumnya (${terakhir.beratKg} kg).`,
      });
    }
    if (turunTinggi > BATAS_TURUN_TINGGI_CM) {
      hasil.push({
        kode: 'tinggi_turun',
        pesan: `Tinggi turun ${turunTinggi.toFixed(1)} cm dari kunjungan sebelumnya (${terakhir.tinggiCm} cm).`,
      });
    }
    if (naikTinggi > BATAS_NAIK_TINGGI_CM) {
      hasil.push({
        kode: 'tinggi_naik_drastis',
        pesan: `Tinggi naik ${naikTinggi.toFixed(1)} cm dari kunjungan sebelumnya (${terakhir.tinggiCm} cm).`,
      });
    }
    return hasil;
  }
}

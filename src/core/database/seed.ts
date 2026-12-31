import * as bcrypt from 'bcryptjs';
import { DatabaseService } from './database.service';
import { ZscoreService } from '../../modules/ridho/zscore/zscore.service';
import { addDays, todayString } from '../common/date.util';
import type { MenuDraft } from '../../modules/fasya/rekomendasi/deepseek.service';

const POSYANDU_MELATI = '11111111-1111-4111-8111-111111111111';
const POSYANDU_MAWAR = '22222222-2222-4222-8222-222222222222';

interface AkunSeed {
  id: string;
  nama: string;
  email: string;
  username: string;
  peran: 'kader' | 'konsulen' | 'orang_tua';
}

interface AnakSeed {
  id: string;
  nik: string;
  nama: string;
  jenisKelamin: 'L' | 'P';
  hariLahir: number;
  namaIbu: string;
  wali: { id: string; nama: string; email: string; username: string; kontak: string };
  alergi: string | null;
  preferensi: string | null;
  anggaran: number | null;
  posyandu: string;
  status: 'aktif' | 'menunggu_consent' | 'menunggu_profil';
  consent: 'aktif' | 'menunggu';
}

interface BahanSeed {
  id: string;
  nama: string;
  harga: number;
  alergen: string[];
  kategori: string;
  satuan: string;
  keterangan: string;
}

const BAHAN: BahanSeed[] = [
  { id: 'ba000001-0000-4000-8000-000000000001', nama: 'Beras', harga: 2000, alergen: [], kategori: 'pokok', satuan: 'porsi', keterangan: 'Sumber karbohidrat utama.' },
  { id: 'ba000001-0000-4000-8000-000000000002', nama: 'Ayam', harga: 4000, alergen: [], kategori: 'protein', satuan: 'porsi', keterangan: 'Protein hewani.' },
  { id: 'ba000001-0000-4000-8000-000000000003', nama: 'Ikan kembung', harga: 3500, alergen: ['ikan'], kategori: 'protein', satuan: 'porsi', keterangan: 'Protein dan omega-3.' },
  { id: 'ba000001-0000-4000-8000-000000000004', nama: 'Telur', harga: 2000, alergen: ['telur'], kategori: 'protein', satuan: 'porsi', keterangan: 'Protein hewani.' },
  { id: 'ba000001-0000-4000-8000-000000000005', nama: 'Tahu', harga: 1500, alergen: ['kedelai'], kategori: 'protein', satuan: 'porsi', keterangan: 'Protein nabati.' },
  { id: 'ba000001-0000-4000-8000-000000000006', nama: 'Tempe', harga: 1500, alergen: ['kedelai'], kategori: 'protein', satuan: 'porsi', keterangan: 'Protein nabati.' },
  { id: 'ba000001-0000-4000-8000-000000000007', nama: 'Susu sapi', harga: 2500, alergen: ['susu'], kategori: 'protein', satuan: 'porsi', keterangan: 'Protein dan kalsium.' },
  { id: 'ba000001-0000-4000-8000-000000000008', nama: 'Wortel', harga: 1000, alergen: [], kategori: 'sayur', satuan: 'porsi', keterangan: 'Sumber vitamin A.' },
  { id: 'ba000001-0000-4000-8000-000000000009', nama: 'Bayam', harga: 1000, alergen: [], kategori: 'sayur', satuan: 'porsi', keterangan: 'Sumber zat besi.' },
  { id: 'ba000001-0000-4000-8000-000000000010', nama: 'Labu siam', harga: 1000, alergen: [], kategori: 'sayur', satuan: 'porsi', keterangan: 'Sayur lembut untuk MPASI.' },
  { id: 'ba000001-0000-4000-8000-000000000011', nama: 'Pisang', harga: 1000, alergen: [], kategori: 'buah', satuan: 'porsi', keterangan: 'Camilan buah.' },
  { id: 'ba000001-0000-4000-8000-000000000012', nama: 'Pepaya', harga: 1500, alergen: [], kategori: 'buah', satuan: 'porsi', keterangan: 'Buah kaya vitamin C.' },
  { id: 'ba000001-0000-4000-8000-000000000013', nama: 'Kentang', harga: 2000, alergen: [], kategori: 'pokok', satuan: 'porsi', keterangan: 'Karbohidrat alternatif.' },
  { id: 'ba000001-0000-4000-8000-000000000014', nama: 'Alpukat', harga: 2500, alergen: [], kategori: 'buah', satuan: 'porsi', keterangan: 'Lemak sehat.' },
  { id: 'ba000001-0000-4000-8000-000000000015', nama: 'Daging sapi', harga: 5000, alergen: [], kategori: 'protein', satuan: 'porsi', keterangan: 'Protein hewani dan zat besi.' },
  { id: 'ba000001-0000-4000-8000-000000000016', nama: 'Kacang hijau', harga: 1500, alergen: ['kacang'], kategori: 'protein', satuan: 'porsi', keterangan: 'Protein nabati.' },
  { id: 'ba000001-0000-4000-8000-000000000017', nama: 'Jagung', harga: 1500, alergen: [], kategori: 'pokok', satuan: 'porsi', keterangan: 'Karbohidrat.' },
  { id: 'ba000001-0000-4000-8000-000000000018', nama: 'Roti', harga: 2000, alergen: ['gluten'], kategori: 'pokok', satuan: 'porsi', keterangan: 'Karbohidrat.' },
  { id: 'ba000001-0000-4000-8000-000000000019', nama: 'Kacang tanah', harga: 1000, alergen: ['kacang'], kategori: 'camilan', satuan: 'porsi', keterangan: 'Camilan protein nabati.' },
  { id: 'ba000001-0000-4000-8000-000000000020', nama: 'Pisang kukus', harga: 1500, alergen: [], kategori: 'camilan', satuan: 'porsi', keterangan: 'Camilan lembut.' },
];

/**
 * Isi data demo lengkap Nuids: Posyandu Melati + Mawar, akun Kader/Konsulen/Wali,
 * 10 anak Melati (7 aktif, 2 menunggu consent, 1 menunggu profil), riwayat kunjungan
 * dengan z-score nyata, kasus eskalasi, bahan makanan, rekomendasi + menu, reminder, notifikasi.
 * Hanya untuk pengembangan/demo.
 */
export async function seedDemo(db: DatabaseService, opsi?: { hariIni?: string; kataSandi?: string }) {
  const hariIni = opsi?.hariIni ?? todayString();
  const kataSandi = opsi?.kataSandi ?? process.env.DEMO_PASSWORD ?? 'nuids123';
  const hash = await bcrypt.hash(kataSandi, 10);
  const zscore = new ZscoreService(db);

  await db.query(`
    TRUNCATE TABLE
      notifikasi, audit_log, kasus_eskalasi, hasil_gizi, kunjungan, consent,
      rekomendasi, menu_bahan, menu, bahan_makanan,
      catatan_telaah, verifikasi_ukur, keputusan_rujuk, dokumen_rujukan, reminder,
      reset_kata_sandi, undangan_wali, kader_ajakan, konsulen_posyandu, tindakan_pengguna,
      anak, orang_tua, kader, konsulen, pengguna, posyandu
    CASCADE
  `);
  await db.query(`SELECT setval('kasus_eskalasi_seq', 143, false)`);
  await db.query(`SELECT setval('dokumen_rujukan_seq', 87, false)`);

  await db.query(
    `INSERT INTO posyandu (id_posyandu, nama, alamat, kelurahan, kecamatan, kota, kode_wilayah, puskesmas, bukti) VALUES
       ($1, 'Posyandu Melati', 'Jl. Melati No. 12, Kel. Sukamaju', 'Sukamaju', 'Sukamaju', 'Bandung', '3273010001', 'Puskesmas Sukamaju', 'SK Kader 001/2020'),
       ($2, 'Posyandu Mawar', 'Jl. Mawar No. 5, Kel. Sukajadi', 'Sukajadi', 'Sukajadi', 'Bandung', '3273010002', 'Puskesmas Sukajadi', 'SK Kader 002/2020')`,
    [POSYANDU_MELATI, POSYANDU_MAWAR],
  );

  const kaderMelati: AkunSeed = {
    id: 'aaaaaaaa-0001-4000-8000-000000000001',
    nama: 'Rina',
    email: 'kader@nuids.test',
    username: 'rina.kader',
    peran: 'kader',
  };
  const konsulenMelati: AkunSeed = {
    id: 'aaaaaaaa-0002-4000-8000-000000000002',
    nama: 'dr. Ratna Sari',
    email: 'konsulen@nuids.test',
    username: 'ratna.konsulen',
    peran: 'konsulen',
  };
  const kaderMawar: AkunSeed = {
    id: 'aaaaaaaa-0003-4000-8000-000000000003',
    nama: 'Budi',
    email: 'kader2@nuids.test',
    username: 'budi.kader',
    peran: 'kader',
  };
  const konsulenMawar: AkunSeed = {
    id: 'aaaaaaaa-0004-4000-8000-000000000004',
    nama: 'dr. Andi Pratama',
    email: 'konsulen2@nuids.test',
    username: 'andi.konsulen',
    peran: 'konsulen',
  };

  const anakSeed: AnakSeed[] = [
    {
      id: 'bbbbbbbb-0001-4000-8000-000000000001',
      nik: '3273010101200001',
      nama: 'Aisyah Putri',
      jenisKelamin: 'P',
      hariLahir: 253,
      namaIbu: 'Sari',
      wali: { id: 'aaaaaaaa-1001-4000-8000-000000000001', nama: 'Sari', email: 'wali.aisyah@nuids.test', username: 'sari.wali', kontak: '081200000001' },
      alergi: 'Tidak ada alergi',
      preferensi: 'Bubur, telur, sayur',
      anggaran: 25000,
      posyandu: POSYANDU_MELATI,
      status: 'aktif',
      consent: 'aktif',
    },
    {
      id: 'bbbbbbbb-0002-4000-8000-000000000002',
      nik: '3273010101200002',
      nama: 'Bagas Ramadhan',
      jenisKelamin: 'L',
      hariLahir: 343,
      namaIbu: 'Dewi',
      wali: { id: 'aaaaaaaa-1002-4000-8000-000000000002', nama: 'Dewi', email: 'wali.bagas@nuids.test', username: 'dewi.wali', kontak: '081200000002' },
      alergi: 'Telur',
      preferensi: 'Nasi lembut, ikan',
      anggaran: 30000,
      posyandu: POSYANDU_MELATI,
      status: 'aktif',
      consent: 'aktif',
    },
    {
      id: 'bbbbbbbb-0003-4000-8000-000000000003',
      nik: '3273010101200003',
      nama: 'Citra Nabila',
      jenisKelamin: 'P',
      hariLahir: 192,
      namaIbu: 'Rina',
      wali: { id: 'aaaaaaaa-1003-4000-8000-000000000003', nama: 'Rina', email: 'wali.citra@nuids.test', username: 'rina.wali', kontak: '081200000003' },
      alergi: 'Tidak ada alergi',
      preferensi: 'ASI, bubur',
      anggaran: 20000,
      posyandu: POSYANDU_MELATI,
      status: 'aktif',
      consent: 'aktif',
    },
    {
      id: 'bbbbbbbb-0004-4000-8000-000000000004',
      nik: '3273010101200004',
      nama: 'Dina Lestari',
      jenisKelamin: 'P',
      hariLahir: 275,
      namaIbu: 'Yuni',
      wali: { id: 'aaaaaaaa-1004-4000-8000-000000000004', nama: 'Yuni', email: 'wali.dina@nuids.test', username: 'yuni.wali', kontak: '081200000004' },
      alergi: 'Tidak ada alergi',
      preferensi: 'Bubur, buah',
      anggaran: 22000,
      posyandu: POSYANDU_MELATI,
      status: 'aktif',
      consent: 'aktif',
    },
    {
      id: 'bbbbbbbb-0005-4000-8000-000000000005',
      nik: '3273010101200005',
      nama: 'Dimas Rizky',
      jenisKelamin: 'L',
      hariLahir: 435,
      namaIbu: 'Rani',
      wali: { id: 'aaaaaaaa-1005-4000-8000-000000000005', nama: 'Rani', email: 'wali.dimas@nuids.test', username: 'rani.wali', kontak: '081200000005' },
      alergi: 'Tidak ada alergi',
      preferensi: 'Nasi, sayur',
      anggaran: 25000,
      posyandu: POSYANDU_MELATI,
      status: 'aktif',
      consent: 'aktif',
    },
    {
      id: 'bbbbbbbb-0006-4000-8000-000000000006',
      nik: '3273010101200006',
      nama: 'Siti Nurhaliza',
      jenisKelamin: 'P',
      hariLahir: 618,
      namaIbu: 'Siti',
      wali: { id: 'aaaaaaaa-1006-4000-8000-000000000006', nama: 'Siti', email: 'wali.siti@nuids.test', username: 'siti.wali', kontak: '081200000006' },
      alergi: 'Tidak ada alergi',
      preferensi: 'Bubur, ikan',
      anggaran: 25000,
      posyandu: POSYANDU_MELATI,
      status: 'aktif',
      consent: 'aktif',
    },
    {
      id: 'bbbbbbbb-0007-4000-8000-000000000007',
      nik: '3273010101200007',
      nama: 'Raka Pratama',
      jenisKelamin: 'L',
      hariLahir: 150,
      namaIbu: 'Mawar',
      wali: { id: 'aaaaaaaa-1007-4000-8000-000000000007', nama: 'Mawar', email: 'wali.raka@nuids.test', username: 'mawar.wali', kontak: '081200000007' },
      alergi: 'Tidak ada alergi',
      preferensi: 'ASI',
      anggaran: 20000,
      posyandu: POSYANDU_MAWAR,
      status: 'aktif',
      consent: 'aktif',
    },
    {
      id: 'bbbbbbbb-0008-4000-8000-000000000008',
      nik: '3273010101200008',
      nama: 'Rizky Maulana',
      jenisKelamin: 'L',
      hariLahir: 500,
      namaIbu: 'Lilis',
      wali: { id: 'aaaaaaaa-1008-4000-8000-000000000008', nama: 'Lilis', email: 'wali.rizky@nuids.test', username: 'rizky.wali', kontak: '081200000008' },
      alergi: 'Tidak ada alergi',
      preferensi: 'Nasi, sayur',
      anggaran: 25000,
      posyandu: POSYANDU_MELATI,
      status: 'aktif',
      consent: 'aktif',
    },
    {
      id: 'bbbbbbbb-0009-4000-8000-000000000009',
      nik: '3273010101200009',
      nama: 'Fajar Nugraha',
      jenisKelamin: 'L',
      hariLahir: 200,
      namaIbu: 'Nur',
      wali: { id: 'aaaaaaaa-1009-4000-8000-000000000009', nama: 'Nur', email: 'wali.fajar@nuids.test', username: 'fajar.wali', kontak: '081200000009' },
      alergi: null,
      preferensi: null,
      anggaran: null,
      posyandu: POSYANDU_MELATI,
      status: 'menunggu_consent',
      consent: 'menunggu',
    },
    {
      id: 'bbbbbbbb-0010-4000-8000-000000000010',
      nik: '3273010101200010',
      nama: 'Galih Saputra',
      jenisKelamin: 'L',
      hariLahir: 240,
      namaIbu: 'Wati',
      wali: { id: 'aaaaaaaa-1010-4000-8000-000000000010', nama: 'Wati', email: 'wali.galih@nuids.test', username: 'galih.wali', kontak: '081200000010' },
      alergi: null,
      preferensi: null,
      anggaran: null,
      posyandu: POSYANDU_MELATI,
      status: 'menunggu_consent',
      consent: 'menunggu',
    },
    {
      id: 'bbbbbbbb-0011-4000-8000-000000000011',
      nik: '3273010101200011',
      nama: 'Nadia Putri',
      jenisKelamin: 'P',
      hariLahir: 300,
      namaIbu: 'Lina',
      wali: { id: 'aaaaaaaa-1011-4000-8000-000000000011', nama: 'Lina', email: 'wali.nadia@nuids.test', username: 'nadia.wali', kontak: '081200000011' },
      alergi: null,
      preferensi: null,
      anggaran: null,
      posyandu: POSYANDU_MELATI,
      status: 'menunggu_profil',
      consent: 'aktif',
    },
  ];

  // 1) Pengguna Kader, Konsulen, Wali
  for (const akun of [kaderMelati, konsulenMelati, kaderMawar, konsulenMawar]) {
    await db.query(
      `INSERT INTO pengguna (id_pengguna, nama, email, username, kata_sandi_hash, peran)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [akun.id, akun.nama, akun.email, akun.username, hash, akun.peran],
    );
  }
  await db.query(
    `INSERT INTO kader (id_pengguna, nip, id_posyandu, status, nik, kontak, bukti, diverifikasi_pada) VALUES
       ($1, '197805122005012001', $2, 'aktif', '3273010101800001', '081200010001', 'SK Kader 001/2020', now()),
       ($3, '198506172010011002', $4, 'aktif', '3273010101850002', '081200010002', 'SK Kader 002/2020', now())`,
    [kaderMelati.id, POSYANDU_MELATI, kaderMawar.id, POSYANDU_MAWAR],
  );
  await db.query(
    `UPDATE posyandu SET diklaim_oleh = $1, diklaim_pada = now(), diverifikasi_oleh = $1, diverifikasi_pada = now() WHERE id_posyandu = $2`,
    [kaderMelati.id, POSYANDU_MELATI],
  );
  await db.query(
    `UPDATE posyandu SET diklaim_oleh = $1, diklaim_pada = now(), diverifikasi_oleh = $1, diverifikasi_pada = now() WHERE id_posyandu = $2`,
    [kaderMawar.id, POSYANDU_MAWAR],
  );
  await db.query(
    `INSERT INTO konsulen (id_pengguna, nomor_sip, id_posyandu, status, masa_berlaku_sip, nomor_str, spesialisasi, institusi, kontak, bukti, diverifikasi_pada) VALUES
       ($1, 'SIP 1102', $2, 'aktif', '2029-12-31', 'STR 1102', 'Dokter Spesialis Anak', 'RSUD Kota Bandung', '081200020001', 'STR/SIP terverifikasi', now()),
       ($3, 'SIP 1207', $4, 'aktif', '2029-12-31', 'STR 1207', 'Dokter Spesialis Anak', 'Puskesmas Sukajadi', '081200020002', 'STR/SIP terverifikasi', now())`,
    [konsulenMelati.id, POSYANDU_MELATI, konsulenMawar.id, POSYANDU_MAWAR],
  );
  await db.query(
    `INSERT INTO konsulen_posyandu (id_konsulen, id_posyandu, status, diajukan_pada, diputuskan_pada, diputuskan_oleh) VALUES
       ($1, $2, 'aktif', now(), now(), $3),
       ($4, $5, 'aktif', now(), now(), $6)`,
    [konsulenMelati.id, POSYANDU_MELATI, kaderMelati.id, konsulenMawar.id, POSYANDU_MAWAR, kaderMawar.id],
  );

  // Demo verifikasi tanpa admin:
  //  - Kader baru (Dina) mendaftar gabung ke Posyandu Melati → menunggu ajakan Kader Rina.
  //  - Konsulen baru (dr. Bayu) mendaftar mandiri → mengajukan tautan ke Posyandu Melati.
  const kaderMenunggu: AkunSeed = {
    id: 'aaaaaaaa-0005-4000-8000-000000000005',
    nama: 'Dina Lestari',
    email: 'kader3@nuids.test',
    username: 'dina.kader',
    peran: 'kader',
  };
  const konsulenMenunggu: AkunSeed = {
    id: 'aaaaaaaa-0006-4000-8000-000000000006',
    nama: 'dr. Bayu Prakoso',
    email: 'konsulen3@nuids.test',
    username: 'bayu.konsulen',
    peran: 'konsulen',
  };
  await db.query(
    `INSERT INTO pengguna (id_pengguna, nama, email, username, kata_sandi_hash, peran, aktif, status_akun, kontak) VALUES
       ($1, $2, $3, $4, $5, 'kader', true, 'menunggu_verifikasi', '081200010003'),
       ($6, $7, $8, $9, $5, 'konsulen', true, 'menunggu_verifikasi', '081200020003')`,
    [kaderMenunggu.id, kaderMenunggu.nama, kaderMenunggu.email, kaderMenunggu.username, hash,
     konsulenMenunggu.id, konsulenMenunggu.nama, konsulenMenunggu.email, konsulenMenunggu.username],
  );
  await db.query(
    `INSERT INTO kader (id_pengguna, nip, id_posyandu, status, nik, kontak, bukti) VALUES
       ($1, '199203152020012003', $2, 'menunggu_verifikasi', '3273010101920003', '081200010003', 'SK Kader 003/2024')`,
    [kaderMenunggu.id, POSYANDU_MELATI],
  );
  await db.query(
    `INSERT INTO konsulen (id_pengguna, nomor_sip, id_posyandu, status, masa_berlaku_sip, nomor_str, spesialisasi, institusi, kontak, bukti) VALUES
       ($1, 'SIP 1309', NULL, 'menunggu_verifikasi', '2030-06-30', 'STR 1309', 'Dokter Spesialis Anak', 'RSUD Kota Bandung', '081200020003', 'STR/SIP terverifikasi')`,
    [konsulenMenunggu.id],
  );
  await db.query(
    `INSERT INTO konsulen_posyandu (id_konsulen, id_posyandu, status) VALUES ($1, $2, 'menunggu')`,
    [konsulenMenunggu.id, POSYANDU_MELATI],
  );

  for (const anak of anakSeed) {
    await db.query(
      `INSERT INTO pengguna (id_pengguna, nama, email, username, kata_sandi_hash, peran)
       VALUES ($1, $2, $3, $4, $5, 'orang_tua')`,
      [anak.wali.id, anak.wali.nama, anak.wali.email, anak.wali.username, hash],
    );
    await db.query(`INSERT INTO orang_tua (id_pengguna, kontak, id_posyandu) VALUES ($1, $2, $3)`, [
      anak.wali.id,
      anak.wali.kontak,
      anak.posyandu,
    ]);
  }

  // 2) Anak + consent
  for (const anak of anakSeed) {
    const tanggalLahir = addDays(hariIni, -anak.hariLahir);
    await db.query(
      `INSERT INTO anak
         (id_anak, nik, nama, jenis_kelamin, tanggal_lahir, nama_ibu, id_posyandu,
          id_wali, alergi, preferensi, anggaran_harian, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        anak.id,
        anak.nik,
        anak.nama,
        anak.jenisKelamin,
        tanggalLahir,
        anak.namaIbu,
        anak.posyandu,
        anak.wali.id,
        anak.alergi,
        anak.preferensi,
        anak.anggaran,
        anak.status,
      ],
    );
    await db.query(
      `INSERT INTO consent (id_anak, id_wali, jenis, status, waktu_diberikan, keterangan, lingkup)
       VALUES ($1, $2, 'pemrosesan_data', $3::status_consent, $4, $5, $6::text[])`,
      [
        anak.id,
        anak.wali.id,
        anak.consent,
        anak.consent === 'aktif' ? new Date(Date.now() - 100 * 86400000).toISOString() : null,
        anak.consent === 'aktif' ? 'Consent demo untuk pengolahan data anak' : 'Permintaan consent saat pendaftaran anak',
        anak.consent === 'aktif' ? ['pemrosesan_data', 'telaah_konsulen', 'rekomendasi_gizi', 'pengingat_kunjungan'] : null,
      ],
    );
  }

  // 3) Riwayat kunjungan (z-score dihitung engine LMS)
  type KunjunganSeed = {
    anakId: string;
    selisihHari: number;
    beratKg: number;
    tinggiCm: number;
    kaderId: string;
    caraUkur?: 'telentang' | 'berdiri';
    kondisi?: string;
    catatan?: string;
  };
  const kunjunganSeed: KunjunganSeed[] = [
    { anakId: anakSeed[0].id, selisihHari: -70, beratKg: 5.6, tinggiCm: 59, kaderId: kaderMelati.id, catatan: 'Kunjungan rutin bulanan.' },
    { anakId: anakSeed[0].id, selisihHari: -39, beratKg: 5.8, tinggiCm: 60, kaderId: kaderMelati.id, catatan: 'Nafsu makan menurun, anak tampak lesu.' },
    { anakId: anakSeed[1].id, selisihHari: -70, beratKg: 8.4, tinggiCm: 72, kaderId: kaderMelati.id },
    { anakId: anakSeed[1].id, selisihHari: -39, beratKg: 8.6, tinggiCm: 73, kaderId: kaderMelati.id },
    { anakId: anakSeed[2].id, selisihHari: -70, beratKg: 5.0, tinggiCm: 56, kaderId: kaderMelati.id },
    { anakId: anakSeed[2].id, selisihHari: -39, beratKg: 5.1, tinggiCm: 57, kaderId: kaderMelati.id },
    { anakId: anakSeed[2].id, selisihHari: 0, beratKg: 5.4, tinggiCm: 58, kaderId: kaderMelati.id, catatan: 'Pengukuran bulan ini.' },
    { anakId: anakSeed[3].id, selisihHari: -37, beratKg: 6.8, tinggiCm: 63, kaderId: kaderMelati.id, catatan: 'Anak aktif, nafsu makan baik.' },
    { anakId: anakSeed[4].id, selisihHari: -1, beratKg: 7.6, tinggiCm: 70, kaderId: kaderMelati.id, catatan: 'Berat naik lambat sejak 2 bulan terakhir.' },
    { anakId: anakSeed[5].id, selisihHari: -2, beratKg: 8.0, tinggiCm: 72, kaderId: kaderMelati.id, catatan: 'Anak tampak lemas, nafsu makan turun.' },
    { anakId: anakSeed[7].id, selisihHari: -30, beratKg: 9.0, tinggiCm: 82, kaderId: kaderMelati.id, catatan: 'Sangat pendek, dirujuk ke DSA.' },
  ];

  const hasilPerKunjungan = new Map<string, { alert: string; kunjunganId: string }>();
  for (const item of kunjunganSeed) {
    const anak = anakSeed.find((a) => a.id === item.anakId)!;
    const tanggalLahir = addDays(hariIni, -anak.hariLahir);
    const tanggalUkur = addDays(hariIni, item.selisihHari);
    const hasil = await zscore.hitung({
      jenisKelamin: anak.jenisKelamin,
      tanggalLahir,
      tanggalUkur,
      beratKg: item.beratKg,
      tinggiCm: item.tinggiCm,
      caraUkur: item.caraUkur ?? 'telentang',
      username: 'seed',
    });
    const kunjungan = await db.query<{ id_kunjungan: string }>(
      `INSERT INTO kunjungan
         (id_anak, tanggal_ukur, berat_kg, tinggi_cm, cara_ukur, kondisi, catatan, id_kader)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id_kunjungan`,
      [
        item.anakId,
        tanggalUkur,
        item.beratKg,
        item.tinggiCm,
        item.caraUkur ?? 'telentang',
        item.kondisi ?? 'sehat',
        item.catatan ?? null,
        item.kaderId,
      ],
    );
    const idKunjungan = kunjungan.rows[0].id_kunjungan;
    await db.query(
      `INSERT INTO hasil_gizi
         (id_kunjungan, id_versi_tabel, z_bbu, z_tbu, z_bbtb,
          kategori_bbu, kategori_tbu, kategori_bbtb, status_bbu, status_tbu, status_bbtb, alert)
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
    hasilPerKunjungan.set(`${item.anakId}:${item.selisihHari}`, {
      alert: hasil.alert,
      kunjunganId: idKunjungan,
    });
  }

  // 4) Kasus eskalasi demo: 3 aktif + 1 selesai (Rizky, rujuk DSA)
  const tahun = hariIni.slice(0, 4);
  const kasusSeed = [
    {
      id: 'cccccccc-0001-4000-8000-000000000001',
      kode: `ESK-${tahun}-0140`,
      anakId: anakSeed[5].id,
      kunjunganKey: `${anakSeed[5].id}:-2`,
      catatan: 'Anak tampak lemas, nafsu makan turun 2 minggu terakhir. Ibu menyebut sering batuk pilek.',
      status: 'dalam_telaah',
      diajukan: `${addDays(hariIni, -2)}T10:05:00+07:00`,
      diterima: `${addDays(hariIni, -2)}T10:20:00+07:00`,
    },
    {
      id: 'cccccccc-0002-4000-8000-000000000002',
      kode: `ESK-${tahun}-0141`,
      anakId: anakSeed[4].id,
      kunjunganKey: `${anakSeed[4].id}:-1`,
      catatan: 'Berat badan naik lambat, tinggi jauh di bawah standar usia. Anak aktif tetapi sulit makan.',
      status: 'menunggu_telaah',
      diajukan: `${addDays(hariIni, -1)}T15:40:00+07:00`,
      diterima: null,
    },
    {
      id: 'cccccccc-0003-4000-8000-000000000003',
      kode: `ESK-${tahun}-0142`,
      anakId: anakSeed[0].id,
      kunjunganKey: `${anakSeed[0].id}:-39`,
      catatan: 'Anak tampak lesu, nafsu makan menurun 3 hari. Ibu mengatakan anak sering diare. Berat turun dibanding kunjungan sebelumnya.',
      status: 'menunggu_telaah',
      diajukan: `${hariIni}T09:12:00+07:00`,
      diterima: null,
    },
    {
      id: 'dddddddd-0001-4000-8000-000000000001',
      kode: `ESK-${tahun}-0143`,
      anakId: anakSeed[7].id,
      kunjunganKey: `${anakSeed[7].id}:-30`,
      catatan: 'Tinggi badan jauh di bawah standar usia, perlu pemeriksaan lanjutan Konsulen.',
      status: 'selesai',
      diajukan: `${addDays(hariIni, -25)}T09:00:00+07:00`,
      diterima: `${addDays(hariIni, -25)}T09:30:00+07:00`,
    },
  ];

  for (const kasus of kasusSeed) {
    const kunjungan = hasilPerKunjungan.get(kasus.kunjunganKey);
    if (!kunjungan) continue;
    const selesai = kasus.status === 'selesai';
    await db.query(
      `INSERT INTO kasus_eskalasi
         (id_kasus, kode, id_anak, id_kunjungan, catatan_klinis, status, id_kader,
          diajukan_pada, id_konsulen, diterima_pada, selesai_pada)
       VALUES ($1, $2, $3, $4, $5, $6::status_kasus, $7, $8, $9, $10, $11)`,
      [
        kasus.id,
        kasus.kode,
        kasus.anakId,
        kunjungan.kunjunganId,
        kasus.catatan,
        kasus.status,
        kaderMelati.id,
        kasus.diajukan,
        kasus.status === 'dalam_telaah' || selesai ? konsulenMelati.id : null,
        kasus.diterima,
        selesai ? `${addDays(hariIni, -20)}T11:40:00+07:00` : null,
      ],
    );
  }

  // Verifikasi + keputusan + dokumen untuk kasus selesai Rizky
  await db.query(
    `INSERT INTO verifikasi_ukur (id_kasus, id_konsulen, status, catatan, waktu)
     VALUES ($1, $2, 'valid', 'Hasil ukur konsisten dengan kunjungan sebelumnya.', $3)`,
    [kasusSeed[3].id, konsulenMelati.id, `${addDays(hariIni, -22)}T10:00:00+07:00`],
  );
  const kep = await db.query<{ id_keputusan: string }>(
    `INSERT INTO keputusan_rujuk (id_kasus, id_konsulen, jenis, alasan, instruksi, waktu)
     VALUES ($1, $2, 'rujuk_dsa', $3, $4, $5)
     RETURNING id_keputusan`,
    [
      kasusSeed[3].id,
      konsulenMelati.id,
      'TB/U di bawah −3 SD (sangat pendek) disertai berat badan kurang. Perlu pemeriksaan klinis lanjutan.',
      'Sampaikan dokumen rujukan kepada wali, jadwalkan kunjungan ke Puskesmas/DSA, catat hasil pemeriksaan pada kunjungan berikutnya.',
      `${addDays(hariIni, -20)}T11:40:00+07:00`,
    ],
  );
  await db.query(
    `INSERT INTO dokumen_rujukan (id_keputusan, nomor, tanggal, tujuan)
     VALUES ($1, $2, $3, $4)`,
    [
      kep.rows[0].id_keputusan,
      `RJK-${tahun}-0087`,
      addDays(hariIni, -20),
      'Puskesmas terdekat / Dokter Spesialis Anak (DSA)',
    ],
  );
  await db.query(`SELECT setval('dokumen_rujukan_seq', 88, false)`);
  await db.query(`SELECT setval('kasus_eskalasi_seq', 144, false)`);

  // 5) Bahan makanan
  for (const b of BAHAN) {
    await db.query(
      `INSERT INTO bahan_makanan (id_bahan, nama, harga, alergen, kategori, satuan, keterangan)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [b.id, b.nama, b.harga, b.alergen, b.kategori, b.satuan, b.keterangan],
    );
  }

  // 6) Rekomendasi + menu demo
  const petaBahan = new Map(BAHAN.map((b) => [b.nama, b]));
  const buatRekomendasi = async (opts: {
    idAnak: string;
    kunjunganKey: string;
    status: 'terbit' | 'menunggu_validasi';
    isi: string;
    pesanKader: string | null;
    menu: { waktuMakan: MenuDraft['waktuMakan']; nama: string; bahan: string[]; alasanGizi: string }[];
    waktuValidasi?: string;
  }) => {
    const kun = hasilPerKunjungan.get(opts.kunjunganKey);
    const rek = await db.query<{ id_rekomendasi: string }>(
      `INSERT INTO rekomendasi
         (id_anak, id_kunjungan, isi, sangkalan, status, id_pembuat, id_validator, waktu_validasi,
          pesan_kader, sumber)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'lokal')
       RETURNING id_rekomendasi`,
      [
        opts.idAnak,
        kun?.kunjunganId ?? null,
        opts.isi,
        'Rekomendasi ini bersifat informatif dan bukan diagnosis. Konsulen tetap memverifikasi.',
        opts.status,
        kaderMelati.id,
        opts.status === 'terbit' ? konsulenMelati.id : null,
        opts.waktuValidasi ?? null,
        opts.pesanKader,
      ],
    );
    const idRek = rek.rows[0].id_rekomendasi;
    for (const m of opts.menu) {
      const bahan = m.bahan.map((n) => petaBahan.get(n)).filter((b): b is BahanSeed => Boolean(b));
      const total = bahan.reduce((sum, b) => sum + b.harga, 0);
      const menu = await db.query<{ id_menu: string }>(
        `INSERT INTO menu (id_rekomendasi, periode, total_biaya, waktu_makan, nama, alasan_gizi)
         VALUES ($1, 'harian', $2, $3, $4, $5) RETURNING id_menu`,
        [idRek, total, m.waktuMakan, m.nama, m.alasanGizi],
      );
      for (const b of bahan) {
        await db.query(`INSERT INTO menu_bahan (id_menu, id_bahan, jumlah) VALUES ($1, $2, 1)`, [
          menu.rows[0].id_menu,
          b.id,
        ]);
      }
    }
  };

  await buatRekomendasi({
    idAnak: anakSeed[0].id,
    kunjunganKey: `${anakSeed[0].id}:-39`,
    status: 'terbit',
    isi: 'Tinggi dan berat Aisyah perlu perhatian. Beri makanan bergizi lengkap dan konsultasikan ke Konsulen. Bahan yang mengandung alergen telah disaring dari menu.',
    pesanKader: 'Beri telur dan sayur setiap hari, ya Bu.',
    waktuValidasi: new Date(Date.now() - 86400000).toISOString(),
    menu: [
      { waktuMakan: 'pagi', nama: 'Pagi: Bubur ayam + sayur', bahan: ['Beras', 'Ayam', 'Bayam'], alasanGizi: 'Karbohidrat dan protein untuk memulai hari.' },
      { waktuMakan: 'siang', nama: 'Siang: Nasi tim telur + wortel', bahan: ['Beras', 'Telur', 'Wortel'], alasanGizi: 'Protein hewani dan vitamin A.' },
      { waktuMakan: 'malam', nama: 'Malam: Bubur ikan + labu', bahan: ['Beras', 'Ikan kembung', 'Labu siam'], alasanGizi: 'Omega-3 dan sayur lembut.' },
      { waktuMakan: 'camilan', nama: 'Camilan: Pisang kukus', bahan: ['Pisang'], alasanGizi: 'Camilan buah yang mudah dicerna.' },
    ],
  });
  await buatRekomendasi({
    idAnak: anakSeed[1].id,
    kunjunganKey: `${anakSeed[1].id}:-39`,
    status: 'menunggu_validasi',
    isi: 'Tinggi dan berat Bagas sesuai usianya. Pertahankan MPASI lengkap: karbohidrat, protein hewani, sayur, dan buah setiap hari. Bahan yang mengandung alergen (telur) telah disaring dari menu.',
    pesanKader: 'Hindari telur, beri ikan dan sayur setiap hari.',
    menu: [
      { waktuMakan: 'pagi', nama: 'Pagi: Bubur ayam + bayam', bahan: ['Beras', 'Ayam', 'Bayam'], alasanGizi: 'Karbohidrat, protein, dan sayur.' },
      { waktuMakan: 'siang', nama: 'Siang: Nasi tim ayam + wortel', bahan: ['Beras', 'Ayam', 'Wortel'], alasanGizi: 'Protein hewani dan vitamin A.' },
      { waktuMakan: 'malam', nama: 'Malam: Bubur ikan kembung + labu', bahan: ['Beras', 'Ikan kembung', 'Labu siam'], alasanGizi: 'Omega-3 dan sayur.' },
      { waktuMakan: 'camilan', nama: 'Camilan: Pisang kukus', bahan: ['Pisang'], alasanGizi: 'Camilan buah.' },
    ],
  });
  await buatRekomendasi({
    idAnak: anakSeed[2].id,
    kunjunganKey: `${anakSeed[2].id}:0`,
    status: 'menunggu_validasi',
    isi: 'Berat Citra perlu ditingkatkan. Berikan makanan padat gizi dalam porsi kecil dan sering. Bahan yang mengandung alergen telah disaring dari menu.',
    pesanKader: 'Coba beri bubur ayam dan sayur 4 kali sehari.',
    menu: [
      { waktuMakan: 'pagi', nama: 'Pagi: Bubur ayam + labu', bahan: ['Beras', 'Ayam', 'Labu siam'], alasanGizi: 'Karbohidrat dan protein.' },
      { waktuMakan: 'siang', nama: 'Siang: Nasi tim tahu + wortel', bahan: ['Beras', 'Tahu', 'Wortel'], alasanGizi: 'Protein nabati dan vitamin A.' },
      { waktuMakan: 'malam', nama: 'Malam: Bubur tempe + bayam', bahan: ['Beras', 'Tempe', 'Bayam'], alasanGizi: 'Protein nabati dan zat besi.' },
      { waktuMakan: 'camilan', nama: 'Camilan: Pepaya', bahan: ['Pepaya'], alasanGizi: 'Buah kaya vitamin C.' },
    ],
  });

  // 7) Reminder aktif (Melati & Mawar)
  await db.query(
    `INSERT INTO reminder (id_posyandu, tanggal_posyandu, jam, kanal_email, aktif, dibuat_oleh)
     VALUES ($1, $2, '08:00', true, true, $3), ($4, $2, '08:00', true, true, $5)`,
    [POSYANDU_MELATI, addDays(hariIni, 21), kaderMelati.id, POSYANDU_MAWAR, kaderMawar.id],
  );

  // 8) Notifikasi demo
  await db.query(
    `INSERT INTO notifikasi (id_pengguna, id_kasus, jenis, judul, isi, tautan, status_baca, kunci_dedupe, dibuat_pada)
     VALUES
       ($1::uuid, null, 'kader_baru', 'Permintaan bergabung Kader',
        'Dina Lestari (NIP 199203152020012003) mengajukan bergabung. Kirim ajakan agar akunnya terverifikasi.', '/kader/posyandu', false,
        'kader_baru:' || $19::text, now() - interval '3 hour'),
       ($1::uuid, null, 'tautan_konsulen', 'Permintaan tautan Konsulen',
        'dr. Bayu Prakoso (Dokter Spesialis Anak, SIP 1309) mengajukan tautan ke Posyandu Melati.', '/kader/posyandu', false,
        'tautan_konsulen:' || $20::text, now() - interval '2 hour'),
       ($1::uuid, $2::uuid, 'eskalasi_baru', 'Eskalasi baru: Dimas Rizky',
        'ESK-' || $11::text || '-0141 · Perlu Konsultasi · diajukan Kader Rina.', $3::text, false,
        'eskalasi_baru:ESK-' || $11::text || '-0141:' || $1::text, $4::timestamptz),
       ($1::uuid, $5::uuid, 'eskalasi_baru', 'Eskalasi baru: Aisyah Putri',
        'ESK-' || $11::text || '-0142 · Perlu Konsultasi · diajukan Kader Rina.', $6::text, false,
        'eskalasi_baru:ESK-' || $11::text || '-0142:' || $1::text, $7::timestamptz),
       ($8::uuid, $9::uuid, 'kasus_diterima', 'Kasus ESK-' || $11::text || '-0140 diterima Konsulen',
        'dr. Ratna Sari mulai menelaah kasus Siti Nurhaliza (ESK-' || $11::text || '-0140).', $10::text, false,
        'kasus_diterima:ESK-' || $11::text || '-0140', $12::timestamptz),
       ($13::uuid, null, 'pengingat_kunjungan', 'Pengingat kunjungan Posyandu (H-3)',
        'Jadwal Posyandu ' || $14::text || ' pukul 08.00 di Posyandu Melati. Bawa buku KIA.', '/wali/notifikasi', false,
        'seed:reminder_h3:' || $13::text, now() - interval '1 day'),
       ($15::uuid, null, 'consent_request', 'Permintaan persetujuan data',
        'Kader Rina mendaftarkan Fajar Nugraha. Mohon berikan persetujuan pengolahan data.', '/wali/consent', false,
        'consent_request:' || $16::text, now() - interval '2 day'),
       ($17::uuid, null, 'consent_request', 'Permintaan persetujuan data',
        'Kader Rina mendaftarkan Galih Saputra. Mohon berikan persetujuan pengolahan data.', '/wali/consent', false,
        'consent_request:' || $18::text, now() - interval '2 day')`,
    [
      konsulenMelati.id,
      kasusSeed[1].id,
      `/konsulen/tinjauan?kasus=${kasusSeed[1].id}`,
      kasusSeed[1].diajukan,
      kasusSeed[2].id,
      `/konsulen/tinjauan?kasus=${kasusSeed[2].id}`,
      kasusSeed[2].diajukan,
      kaderMelati.id,
      kasusSeed[0].id,
      `/kader/eskalasi/status/${kasusSeed[0].id}`,
      tahun,
      kasusSeed[0].diterima,
      anakSeed[0].wali.id,
      addDays(hariIni, 21),
      anakSeed[8].wali.id,
      anakSeed[8].id,
      anakSeed[9].wali.id,
      anakSeed[9].id,
      kaderMenunggu.id,
      konsulenMenunggu.id,
    ],
  );

  return {
    hariIni,
    posyandu: 2,
    pengguna: 6 + anakSeed.length,
    anak: anakSeed.length,
    kunjungan: kunjunganSeed.length,
    eskalasi: kasusSeed.length,
    bahan: BAHAN.length,
    akunDemo: [
      { email: kaderMelati.email, username: kaderMelati.username, peran: 'kader', kataSandi },
      { email: konsulenMelati.email, username: konsulenMelati.username, peran: 'konsulen', kataSandi },
      { email: 'wali.aisyah@nuids.test', username: 'sari.wali', peran: 'orang_tua', kataSandi },
      { email: 'wali.rizky@nuids.test', username: 'rizky.wali', peran: 'orang_tua', kataSandi },
    ],
  };
}

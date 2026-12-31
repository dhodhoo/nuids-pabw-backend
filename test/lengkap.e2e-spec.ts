import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { DatabaseService } from '../src/core/database/database.service';
import { seedDemo } from '../src/core/database/seed';
import { configureApp } from '../src/bootstrap';
import { addDays, todayString } from '../src/core/common/date.util';
import { AppModule } from '../src/app.module';
import { startTestDatabase, TestDatabase } from './test-database';

const ID = {
  aisyah: 'bbbbbbbb-0001-4000-8000-000000000001',
  bagas: 'bbbbbbbb-0002-4000-8000-000000000002',
  citra: 'bbbbbbbb-0003-4000-8000-000000000003',
  dina: 'bbbbbbbb-0004-4000-8000-000000000004',
  dimas: 'bbbbbbbb-0005-4000-8000-000000000005',
  siti: 'bbbbbbbb-0006-4000-8000-000000000006',
  rizky: 'bbbbbbbb-0008-4000-8000-000000000008',
  fajar: 'bbbbbbbb-0009-4000-8000-000000000009',
  nadia: 'bbbbbbbb-0011-4000-8000-000000000011',
  kasusSiti: 'cccccccc-0001-4000-8000-000000000001',
  kasusDimas: 'cccccccc-0002-4000-8000-000000000002',
  kasusAisyah: 'cccccccc-0003-4000-8000-000000000003',
  kasusRizky: 'dddddddd-0001-4000-8000-000000000001',
  waliRizky: 'aaaaaaaa-1008-4000-8000-000000000008',
};

describe('Nuids — aplikasi lengkap (e2e fitur SD-01/02/04/05/07/08/09/10)', () => {
  let testDb: TestDatabase;
  let app: INestApplication;
  let kaderToken: string;
  let konsulenToken: string;
  let waliToken: string;
  let waliRizkyToken: string;
  let kaderMawarToken: string;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.url;
    process.env.DATABASE_SSL = 'false';
    process.env.JWT_SECRET = 'rahasia-uji-e2e';
    process.env.CRON_SECRET = 'rahasia-cron-uji';
    process.env.APP_TIMEZONE = 'Asia/Jakarta';
    process.env.ALLOW_DEV_RESET_TOKEN = 'true';
    delete process.env.DEEPSEEK_API_KEY;
    delete process.env.RESEND_API_KEY;

    const seeding = new DatabaseService();
    await seedDemo(seeding, { kataSandi: 'nuids123' });
    await seeding.onModuleDestroy();

    app = await NestFactory.create(AppModule);
    configureApp(app);
    await app.init();
  }, 60000);

  afterAll(async () => {
    await app?.close();
    await testDb?.stop();
  });

  const api = () => request(app.getHttpServer());

  async function login(identitas: string, password = 'nuids123'): Promise<string> {
    const res = await api().post('/api/auth/login').send({ identitas, password }).expect(201);
    return res.body.accessToken as string;
  }

  it('login memakai username dan mengunci 15 menit setelah 5 percobaan gagal', async () => {
    kaderToken = await login('rina.kader');
    konsulenToken = await login('ratna.konsulen');
    waliToken = await login('sari.wali');
    waliRizkyToken = await login('rizky.wali');
    kaderMawarToken = await login('budi.kader');
    expect(kaderToken).toBeTruthy();

    const profil = await api().get('/api/auth/me').set('Authorization', `Bearer ${kaderToken}`).expect(200);
    expect(profil.body.peran).toBe('kader');
    expect(profil.body.namaPosyandu).toBe('Posyandu Melati');
    expect(profil.body.nip).toBeTruthy();

    // 5 percobaan salah → akun terkunci 15 menit
    for (let i = 0; i < 4; i++) {
      await api().post('/api/auth/login').send({ identitas: 'mawar.wali', password: 'salah-terus' }).expect(401);
    }
    const kelima = await api()
      .post('/api/auth/login')
      .send({ identitas: 'mawar.wali', password: 'salah-terus' })
      .expect(401);
    expect(kelima.body.message).toMatch(/dikunci/i);
    const benarSaatKunci = await api()
      .post('/api/auth/login')
      .send({ identitas: 'mawar.wali', password: 'nuids123' })
      .expect(401);
    expect(benarSaatKunci.body.message).toMatch(/dikunci/i);
  });

  it('lupa kata sandi mengembalikan token demo lalu reset sekali pakai', async () => {
    const lupa = await api()
      .post('/api/auth/lupa-kata-sandi')
      .send({ identitas: 'yuni.wali' })
      .expect(200);
    expect(lupa.body.ok).toBe(true);
    expect(typeof lupa.body.tokenDemo).toBe('string');

    const token = lupa.body.tokenDemo as string;
    const reset = await api()
      .post('/api/auth/reset-kata-sandi')
      .send({ token, kataSandiBaru: 'sandibaru1' })
      .expect(200);
    expect(reset.body.ok).toBe(true);

    // token sekali pakai
    await api()
      .post('/api/auth/reset-kata-sandi')
      .send({ token, kataSandiBaru: 'sandibaru2' })
      .expect(401);

    const loginBaru = await api()
      .post('/api/auth/login')
      .send({ identitas: 'yuni.wali', password: 'sandibaru1' })
      .expect(201);
    expect(loginBaru.body.accessToken).toBeTruthy();

    // identitas tidak dikenal tetap { ok: true } tanpa token
    const anonim = await api()
      .post('/api/auth/lupa-kata-sandi')
      .send({ identitas: 'tidak.ada@nuids.test' })
      .expect(200);
    expect(anonim.body.ok).toBe(true);
    expect(anonim.body.tokenDemo).toBeUndefined();
  });

  it('kader buat akun wali terpisah, tautkan anak ke wali, wali aktif & setuju consent → profil lengkap → aktif', async () => {
    const nik = '3273019999990001';
    // 1) Akun wali dibuat lebih dulu lewat menu Akun Wali (tanpa anak).
    const buatWali = await api()
      .post('/api/kader/wali')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({
        nama: 'Wali Uji',
        username: 'wali.uji',
        email: 'wali.uji@nuids.test',
        kontak: '081299990000',
      })
      .expect(201);
    const idWali = buatWali.body.id as string;
    expect(idWali).toBeTruthy();
    expect(buatWali.body.statusAkun).toBe('menunggu_aktivasi');
    expect(buatWali.body.undangan.status).toBe('menunggu');
    const tautanWali = buatWali.body.undangan.tautanDemo as string;
    expect(typeof tautanWali).toBe('string');

    // Email/username ganda ditolak
    await api()
      .post('/api/kader/wali')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ nama: 'Ganda', username: 'wali.uji', email: 'ganda@nuids.test', kontak: '081299990001' })
      .expect(409);

    const daftarAkun = await api()
      .get('/api/kader/wali')
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);
    const akunBaru = daftarAkun.body.data.find((w: { id: string }) => w.id === idWali);
    expect(akunBaru).toBeTruthy();
    expect(akunBaru.jumlahAnak).toBe(0);

    // 2) Tambah anak menautkan akun wali yang sudah ada (bukan membuat akun baru).
    await api()
      .post('/api/anak')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({
        nama: 'Tanpa Wali',
        nik: '3273019999990009',
        tanggalLahir: addDays(todayString(), -420),
        jenisKelamin: 'L',
      })
      .expect(400);
    // Wali Posyandu lain tidak boleh ditautkan lintas Posyandu.
    await api()
      .post('/api/anak')
      .set('Authorization', `Bearer ${kaderMawarToken}`)
      .send({
        nama: 'Lintas Posyandu',
        nik: '3273019999990010',
        tanggalLahir: addDays(todayString(), -420),
        jenisKelamin: 'L',
        wali: { idWali },
      })
      .expect(400);

    const tambah = await api()
      .post('/api/anak')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({
        nama: 'Uji Coba Anak',
        nik,
        tanggalLahir: addDays(todayString(), -420),
        jenisKelamin: 'P',
        namaIbu: 'Ibu Uji',
        wali: { idWali },
      })
      .expect(201);
    const idAnak = tambah.body.anak.id as string;
    expect(tambah.body.anak.status).toBe('menunggu_consent');
    expect(tambah.body.wali.id).toBe(idWali);
    expect(tambah.body.wali.dibuatBaru).toBe(false);
    expect(tambah.body.wali.statusAktivasi).toBe('menunggu_aktivasi');
    expect(tambah.body.consent.status).toBe('menunggu');

    // NIK duplikat ditolak
    await api()
      .post('/api/anak')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({
        nama: 'Duplikat',
        nik,
        tanggalLahir: addDays(todayString(), -200),
        jenisKelamin: 'L',
        wali: { idWali },
      })
      .expect(409);

    // Sebelum aktivasi: login ditolak dengan pesan aktivasi
    const sebelumAktivasi = await api()
      .post('/api/auth/login')
      .send({ identitas: 'wali.uji@nuids.test', password: 'apa-saja-123' })
      .expect(401);
    expect(String(sebelumAktivasi.body.message)).toMatch(/aktivasi/i);

    // Aktivasi wali lewat tautan undangan → setel kata sandi → langsung dapat token
    const tokenUndangan = new URL(tautanWali).searchParams.get('token') ?? '';
    expect(tokenUndangan.length).toBeGreaterThan(10);
    const infoAkt = await api().get(`/api/pendaftaran/aktivasi/${tokenUndangan}`).expect(200);
    expect(infoAkt.body.namaAnak).toBe('Uji Coba Anak');
    const aktivasi = await api()
      .post('/api/pendaftaran/aktivasi')
      .send({ token: tokenUndangan, kataSandi: 'walijaga123' })
      .expect(200);
    expect(aktivasi.body.ok).toBe(true);
    expect(aktivasi.body.accessToken).toBeTruthy();
    // Token aktivasi sekali pakai
    await api()
      .post('/api/pendaftaran/aktivasi')
      .send({ token: tokenUndangan, kataSandi: 'walijaga456' })
      .expect(404);

    // Wali baru: lihat anak, consent belum aktif → kunjungan terkunci
    const waliUjiToken = aktivasi.body.accessToken as string;
    const daftarWali = await api().get('/api/anak').set('Authorization', `Bearer ${waliUjiToken}`).expect(200);
    expect(daftarWali.body.data.some((a: { id: string }) => a.id === idAnak)).toBe(true);

    const notif = await api()
      .get('/api/notifikasi')
      .set('Authorization', `Bearer ${waliUjiToken}`)
      .expect(200);
    expect(notif.body.data.some((n: { jenis: string }) => n.jenis === 'consent_request')).toBe(true);

    // Kader belum bisa catat kunjungan sebelum consent & profil lengkap
    await api()
      .post('/api/kader/kunjungan')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({
        idAnak,
        tanggalUkur: todayString(),
        beratKg: 7.5,
        tinggiCm: 68,
        caraUkur: 'telentang',
      })
      .expect(400);

    // Wali setuju
    const setuju = await api()
      .post(`/api/wali/anak/${idAnak}/consent`)
      .set('Authorization', `Bearer ${waliUjiToken}`)
      .send({ aksi: 'setuju' })
      .expect(201);
    expect(setuju.body.consent.status).toBe('aktif');
    expect(setuju.body.statusAnak).toBe('menunggu_profil');

    // Detail wali: consent aktif tapi profil belum lengkap
    const detail = await api().get(`/api/anak/${idAnak}`).set('Authorization', `Bearer ${kaderToken}`).expect(200);
    expect(detail.body.data.status).toBe('menunggu_profil');
    expect(detail.body.data.consent.status).toBe('aktif');

    // Kader lengkapi profil → aktif
    const ubah = await api()
      .patch(`/api/anak/${idAnak}`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ alergi: 'Tidak ada alergi', preferensi: 'Bubur, sayur', anggaranHarian: 20000 })
      .expect(200);
    expect(ubah.body.anak.status).toBe('aktif');

    // Wali mencabut → ditangguhkan, data kunjungan tidak dapat diakses
    const cabut = await api()
      .post(`/api/wali/anak/${idAnak}/consent`)
      .set('Authorization', `Bearer ${waliUjiToken}`)
      .send({ aksi: 'cabut' })
      .expect(201);
    expect(cabut.body.statusAnak).toBe('ditangguhkan');
    const dash = await api()
      .get(`/api/wali/anak/${idAnak}`)
      .set('Authorization', `Bearer ${waliUjiToken}`)
      .expect(200);
    expect(dash.body.aksesTerbatas).toBe(true);
    expect(dash.body.grafik).toBeNull();

    // Setuju kembali → aktif (profil sudah lengkap)
    const setuju2 = await api()
      .post(`/api/wali/anak/${idAnak}/consent`)
      .set('Authorization', `Bearer ${waliUjiToken}`)
      .send({ aksi: 'setuju' })
      .expect(201);
    expect(setuju2.body.statusAnak).toBe('aktif');

    // Ajukan hapus lalu batalkan
    const ajukan = await api()
      .post(`/api/wali/anak/${idAnak}/consent`)
      .set('Authorization', `Bearer ${waliUjiToken}`)
      .send({ aksi: 'ajukan_hapus', alasan: 'Pindah domisili' })
      .expect(201);
    expect(ajukan.body.consent.status).toBe('diajukan_hapus');
    const batal = await api()
      .post(`/api/wali/anak/${idAnak}/consent`)
      .set('Authorization', `Bearer ${waliUjiToken}`)
      .send({ aksi: 'batalkan_hapus' })
      .expect(201);
    expect(batal.body.consent.status).toBe('aktif');

    // Ajukan hapus lagi lalu kader proses hapus → anak hilang
    await api()
      .post(`/api/wali/anak/${idAnak}/consent`)
      .set('Authorization', `Bearer ${waliUjiToken}`)
      .send({ aksi: 'ajukan_hapus' })
      .expect(201);
    await api()
      .post(`/api/kader/anak/${idAnak}/proses-hapus`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(201);
    await api().get(`/api/anak/${idAnak}`).set('Authorization', `Bearer ${kaderToken}`).expect(404);
  });

  it('akun wali dapat dibuat dan diaktivasi tanpa data anak', async () => {
    const buat = await api()
      .post('/api/kader/wali')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({
        nama: 'Wali Lepas',
        username: 'wali.lepas',
        email: 'wali.lepas@nuids.test',
        kontak: '081299990002',
      })
      .expect(201);
    const token = new URL(buat.body.undangan.tautanDemo as string).searchParams.get('token') ?? '';
    const info = await api().get(`/api/pendaftaran/aktivasi/${token}`).expect(200);
    expect(info.body.namaAnak).toBeNull();
    expect(info.body.idAnak).toBeNull();
    const aktivasi = await api()
      .post('/api/pendaftaran/aktivasi')
      .send({ token, kataSandi: 'walijaga123' })
      .expect(200);
    expect(aktivasi.body.idAnak).toBeNull();
    const daftar = await api()
      .get('/api/anak')
      .set('Authorization', `Bearer ${aktivasi.body.accessToken as string}`)
      .expect(200);
    expect(daftar.body.data).toHaveLength(0);
  });

  it('consent per lingkup: wajib/opsional, rincian, efek ke rekomendasi & pengingat', async () => {
    const tokenRizky = await login('rizky.wali');
    const awal = await api()
      .get(`/api/anak/${ID.rizky}/consent`)
      .set('Authorization', `Bearer ${tokenRizky}`)
      .expect(200);
    expect(awal.body.katalog).toHaveLength(4);
    expect(awal.body.katalog.filter((k: { wajib: boolean }) => k.wajib)).toHaveLength(2);
    expect(awal.body.rincian.every((r: { disetujui: boolean }) => r.disetujui)).toBe(true);
    expect(awal.body.consent.lingkup).toHaveLength(4);

    // Lingkup wajib tidak boleh dilewati
    const kurang = await api()
      .post(`/api/wali/anak/${ID.rizky}/consent`)
      .set('Authorization', `Bearer ${tokenRizky}`)
      .send({ aksi: 'setuju', lingkup: ['pemrosesan_data'] })
      .expect(400);
    expect(String(kurang.body.message)).toMatch(/wajib/i);

    // Perbarui lingkup: hanya dua yang wajib
    const sebagian = await api()
      .post(`/api/wali/anak/${ID.rizky}/consent`)
      .set('Authorization', `Bearer ${tokenRizky}`)
      .send({ aksi: 'setuju', lingkup: ['pemrosesan_data', 'telaah_konsulen'] })
      .expect(201);
    expect(sebagian.body.consent.status).toBe('aktif');
    expect(sebagian.body.consent.lingkup).toEqual(['pemrosesan_data', 'telaah_konsulen']);
    const rincian = sebagian.body.rincian as { kode: string; disetujui: boolean }[];
    expect(rincian.find((r) => r.kode === 'rekomendasi_gizi')?.disetujui).toBe(false);
    expect(rincian.find((r) => r.kode === 'pengingat_kunjungan')?.disetujui).toBe(false);

    // Dashboard wali menandai lingkup yang belum disetujui
    const dash = await api()
      .get(`/api/wali/anak/${ID.rizky}`)
      .set('Authorization', `Bearer ${tokenRizky}`)
      .expect(200);
    expect(dash.body.lingkupAktif).toEqual({
      pemrosesan_data: true,
      telaah_konsulen: true,
      rekomendasi_gizi: false,
      pengingat_kunjungan: false,
    });

    // Rekomendasi gizi ditolak karena lingkup belum disetujui
    const gen = await api()
      .post(`/api/rekomendasi/anak/${ID.rizky}/generate`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({})
      .expect(400);
    expect(String(gen.body.message)).toMatch(/lingkup rekomendasi gizi/i);

    // Wali tanpa lingkup pengingat tidak masuk daftar penerima reminder
    const rem = await api().get('/api/reminder').set('Authorization', `Bearer ${kaderToken}`).expect(200);
    expect(rem.body.reminder.penerima.some((p: { id: string }) => p.id === ID.waliRizky)).toBe(false);

    // Setujui kembali seluruh lingkup
    const lengkap = await api()
      .post(`/api/wali/anak/${ID.rizky}/consent`)
      .set('Authorization', `Bearer ${tokenRizky}`)
      .send({
        aksi: 'setuju',
        lingkup: ['pemrosesan_data', 'telaah_konsulen', 'rekomendasi_gizi', 'pengingat_kunjungan'],
      })
      .expect(201);
    expect(lengkap.body.consent.lingkup).toHaveLength(4);
    const rem2 = await api().get('/api/reminder').set('Authorization', `Bearer ${kaderToken}`).expect(200);
    expect(rem2.body.reminder.penerima.some((p: { id: string }) => p.id === ID.waliRizky)).toBe(true);
  });

  it('profil belum lengkap menolak generate rekomendasi; generate bebas alergen & anggaran, kirim, tolak, setujui', async () => {
    // Nadia: menunggu_profil → generate ditolak
    const tolak = await api()
      .post(`/api/rekomendasi/anak/${ID.nadia}/generate`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({})
      .expect(400);
    expect(tolak.body.message).toMatch(/profil/i);

    // Bagas: alergi telur, anggaran 30000
    const gen = await api()
      .post(`/api/rekomendasi/anak/${ID.bagas}/generate`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({})
      .expect(201);
    const rek = gen.body;
    expect(rek.status).toBe('draf');
    expect(rek.sumber).toBe('lokal');
    expect(rek.menu).toHaveLength(4);
    expect(rek.totalBiaya).toBeLessThanOrEqual(30000);
    const semuaBahan = rek.menu.flatMap((m: { bahan: { nama: string; alergen: string[] }[] }) => m.bahan);
    expect(semuaBahan.length).toBeGreaterThan(0);
    for (const b of semuaBahan) {
      expect((b.alergen ?? []).map((x: string) => x.toLowerCase())).not.toContain('telur');
      expect(b.nama.toLowerCase()).not.toContain('telur');
    }

    // Simpan draf & kirim untuk validasi
    const ubah = await api()
      .patch(`/api/rekomendasi/${rek.id}`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ isi: 'Rekomendasi gizi untuk Bagas dengan menu bebas telur dan anggaran terjaga.', pesanKader: 'Hindari telur ya Bu.' })
      .expect(200);
    expect(ubah.body.status).toBe('draf');
    const kirim = await api()
      .post(`/api/rekomendasi/${rek.id}/kirim`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);
    expect(kirim.body.status).toBe('menunggu_validasi');

    // Antrean validasi konsulen berisi rekomendasi Bagas
    const antrean = await api()
      .get('/api/konsulen/validasi')
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(antrean.body.items.some((r: { id: string }) => r.id === rek.id)).toBe(true);

    // Tolak dengan alasan < 20 ditolak 400
    const tolakPendek = await api()
      .post(`/api/konsulen/validasi/${rek.id}/tolak`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .send({ alasan: 'terlalu singkat' })
      .expect(400);
    expect(JSON.stringify(tolakPendek.body.message)).toMatch(/20 karakter/i);

    // Tolak dengan alasan cukup → ditolak + alasan tersimpan
    const ditolak = await api()
      .post(`/api/konsulen/validasi/${rek.id}/tolak`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .send({ alasan: 'Menu kurang bervariasi dan protein hewani perlu ditambah.' })
      .expect(200);
    expect(ditolak.body.status).toBe('ditolak');
    expect(ditolak.body.alasanPenolakan).toMatch(/kurang bervariasi/i);

    // Kader generate ulang pada rekomendasi ditolak → draf lagi, alasan hilang
    const genUlang = await api()
      .post(`/api/rekomendasi/anak/${ID.bagas}/generate`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ idRekomendasi: rek.id })
      .expect(201);
    expect(genUlang.body.status).toBe('draf');
    expect(genUlang.body.alasanPenolakan).toBeNull();

    await api()
      .post(`/api/rekomendasi/${rek.id}/kirim`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);
    const setujui = await api()
      .post(`/api/konsulen/validasi/${rek.id}/setujui`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(setujui.body.status).toBe('terbit');
    expect(setujui.body.validator).toBeTruthy();

    // Wali Bagas melihat rekomendasi terbit di dashboard
    const waliBagasToken = await login('dewi.wali');
    const dash = await api()
      .get(`/api/wali/anak/${ID.bagas}`)
      .set('Authorization', `Bearer ${waliBagasToken}`)
      .expect(200);
    expect(dash.body.rekomendasi.length).toBeGreaterThanOrEqual(1);
    expect(dash.body.rekomendasi[0].validator).toBeTruthy();
    expect(dash.body.rekomendasi[0].menu).toHaveLength(4);

    // Anggaran sangat kecil → catatan keterbatasan
    await api()
      .patch(`/api/anak/${ID.citra}`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ anggaranHarian: 1000 })
      .expect(200);
    const genMurah = await api()
      .post(`/api/rekomendasi/anak/${ID.citra}/generate`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({})
      .expect(201);
    expect(genMurah.body.catatanKeterbatasan).toMatch(/anggaran/i);
  });

  it('verifikasi valid → siap_diputuskan → keputusan rujuk_dsa + dokumen PDF', async () => {
    // Siti sudah dalam_telaah di seed
    const verif = await api()
      .post(`/api/konsulen/tinjauan/${ID.kasusSiti}/verifikasi`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .send({ status: 'valid', catatan: 'Hasil ukur konsisten.' })
      .expect(200);
    expect(verif.body.kasus.status).toBe('siap_diputuskan');
    expect(verif.body.verifikasiUkur.length).toBeGreaterThanOrEqual(1);

    const keputusan = await api()
      .post(`/api/konsulen/tinjauan/${ID.kasusSiti}/keputusan`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .send({
        jenis: 'rujuk_dsa',
        alasan: 'Berat badan jauh di bawah standar dan nafsu makan menurun.',
        instruksi: 'Rujuk ke Puskesmas untuk pemeriksaan lanjutan.',
      })
      .expect(200);
    expect(keputusan.body.kasus.status).toBe('selesai');
    expect(keputusan.body.keputusan.jenis).toBe('rujuk_dsa');
    expect(keputusan.body.keputusan.dokumen.nomor).toMatch(/^RJK-\d{4}-\d{4}$/);

    const pdf = await api()
      .get(`/api/eskalasi/${ID.kasusSiti}/dokumen-rujukan.pdf`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(pdf.headers['content-type']).toMatch(/application\/pdf/);
    expect(Buffer.from(pdf.body).subarray(0, 4).toString()).toBe('%PDF');

    // Wali Siti juga bisa mengunduh dokumen (consent aktif)
    const waliSitiToken = await login('siti.wali');
    await api()
      .get(`/api/eskalasi/${ID.kasusSiti}/dokumen-rujukan.pdf`)
      .set('Authorization', `Bearer ${waliSitiToken}`)
      .expect(200);

    // Kader Posyandu lain tidak boleh melihat dokumen (404)
    await api()
      .get(`/api/eskalasi/${ID.kasusSiti}/dokumen-rujukan.pdf`)
      .set('Authorization', `Bearer ${kaderMawarToken}`)
      .expect(404);
  });

  it('verifikasi perlu_ukur_ulang + kunjungan baru → dalam_telaah; keputusan tangani_posyandu', async () => {
    // Dimas kasus menunggu_telaah → terima dulu
    await api()
      .post(`/api/konsulen/tinjauan/${ID.kasusDimas}/terima`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);

    const verif = await api()
      .post(`/api/konsulen/tinjauan/${ID.kasusDimas}/verifikasi`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .send({ status: 'perlu_ukur_ulang', catatan: 'Posisi ukur kurang tepat.' })
      .expect(200);
    expect(verif.body.kasus.status).toBe('menunggu_ukur_ulang');

    // Kader catat kunjungan ulang → kasus kembali dalam_telaah
    const kunjungan = await api()
      .post('/api/kader/kunjungan')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({
        idAnak: ID.dimas,
        tanggalUkur: todayString(),
        beratKg: 7.9,
        tinggiCm: 71,
        caraUkur: 'telentang',
        catatan: 'Pengukuran ulang.',
      })
      .expect(201);
    expect(kunjungan.body.kunjunganUlangUntukKasus?.id).toBe(ID.kasusDimas);

    const detail = await api()
      .get(`/api/eskalasi/${ID.kasusDimas}`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(detail.body.kasus.status).toBe('dalam_telaah');

    // Verifikasi valid → keputusan tangani_posyandu → masuk pemantauan
    await api()
      .post(`/api/konsulen/tinjauan/${ID.kasusDimas}/verifikasi`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .send({ status: 'valid' })
      .expect(200);
    const keputusan = await api()
      .post(`/api/konsulen/tinjauan/${ID.kasusDimas}/keputusan`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .send({
        jenis: 'tangani_posyandu',
        alasan: 'Status gizi membaik, cukup pemantauan rutin di Posyandu.',
        instruksi: 'Lanjutkan pemantauan bulanan.',
      })
      .expect(200);
    expect(keputusan.body.keputusan.jenis).toBe('tangani_posyandu');
    expect(keputusan.body.keputusan.dokumen).toBeNull();

    const antrean = await api()
      .get('/api/kader/antrean')
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);
    const dimas = antrean.body.items.find((i: { id: string }) => i.id === ID.dimas);
    expect(dimas.masukPemantauan).toBe(true);
  });

  it('reminder simpan + task H-3/H-0 dedupe + lewati anak yang sudah kunjungan hari ini', async () => {
    const target = addDays(todayString(), 3);
    const simpan = await api()
      .post('/api/reminder')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ tanggalPosyandu: target, jam: '08:00', kanalEmail: true })
      .expect(201);
    expect(simpan.body.reminder.tanggalPosyandu).toBe(target);
    expect(simpan.body.reminder.h3.tanggal).toBe(todayString());
    expect(simpan.body.reminder.jumlahPenerima).toBeGreaterThanOrEqual(1);

    const pertama = await api()
      .post('/api/internal/tasks/reminder-kunjungan')
      .set('x-cron-secret', 'rahasia-cron-uji')
      .expect(200);
    expect(pertama.body.notifikasiDibuat).toBeGreaterThanOrEqual(1);

    const kedua = await api()
      .post('/api/internal/tasks/reminder-kunjungan')
      .set('x-cron-secret', 'rahasia-cron-uji')
      .expect(200);
    expect(kedua.body.notifikasiDibuat).toBe(0);

    // Tanpa secret → 403
    await api().post('/api/internal/tasks/reminder-kunjungan').expect(403);

    // H-0: jadwal hari ini, skip anak yang sudah dikunjungi hari ini (Citra), kirim untuk yang belum
    const h0 = await api()
      .post('/api/reminder')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ tanggalPosyandu: todayString(), jam: '08:00', kanalEmail: false })
      .expect(201);
    expect(h0.body.reminder.h0.tanggal).toBe(todayString());
    const kirimH0 = await api()
      .get('/api/internal/tasks/reminder-kunjungan')
      .set('Authorization', 'Bearer rahasia-cron-uji')
      .expect(200);
    expect(kirimH0.body.notifikasiDibuat).toBeGreaterThanOrEqual(1);
    const ulangH0 = await api()
      .get('/api/internal/tasks/reminder-kunjungan')
      .set('Authorization', 'Bearer rahasia-cron-uji')
      .expect(200);
    expect(ulangH0.body.notifikasiDibuat).toBe(0);

    // Tanggal lampau ditolak
    await api()
      .post('/api/reminder')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ tanggalPosyandu: addDays(todayString(), -1), kanalEmail: false })
      .expect(400);

    // Kembalikan jadwal aktif ke H+21 agar data uji berikut konsisten
    await api()
      .post('/api/reminder')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ tanggalPosyandu: addDays(todayString(), 21), jam: '08:00', kanalEmail: true })
      .expect(201);
  });

  it('wali dashboard/grafik/riwayat/dokumen + RBAC', async () => {
    const dash = await api()
      .get(`/api/wali/anak/${ID.aisyah}`)
      .set('Authorization', `Bearer ${waliToken}`)
      .expect(200);
    expect(dash.body.aksesTerbatas).toBe(false);
    expect(dash.body.grafik.bbu.seri.median.length).toBeGreaterThan(0);
    expect(dash.body.grafik.tbu.seri.median.length).toBeGreaterThan(0);
    expect(dash.body.grafik.bbtb.seri.median.length).toBeGreaterThan(0);
    expect(dash.body.grafik.bbu.titik.length).toBeGreaterThan(0);
    expect(dash.body.grafik.tbu.titik.length).toBeGreaterThan(0);
    expect(dash.body.grafik.bbtb.titik.length).toBeGreaterThan(0);
    expect(dash.body.rekomendasi[0].validator).toBe('dr. Ratna Sari');
    expect(dash.body.reminder).not.toBeNull();

    // Wali Rizky: keputusan rujuk_dsa + dokumen
    const dashRizky = await api()
      .get(`/api/wali/anak/${ID.rizky}`)
      .set('Authorization', `Bearer ${waliRizkyToken}`)
      .expect(200);
    expect(dashRizky.body.keputusan.jenis).toBe('rujuk_dsa');
    expect(dashRizky.body.keputusan.dokumen.nomor).toMatch(/^RJK-/);

    const pdf = await api()
      .get(`/api/eskalasi/${ID.kasusRizky}/dokumen-rujukan.pdf`)
      .set('Authorization', `Bearer ${waliRizkyToken}`)
      .expect(200);
    expect(pdf.headers['content-type']).toMatch(/application\/pdf/);

    // Wali tidak boleh mengakses anak wali lain
    await api().get(`/api/wali/anak/${ID.aisyah}`).set('Authorization', `Bearer ${waliRizkyToken}`).expect(404);
    await api().get(`/api/wali/anak/${ID.aisyah}`).set('Authorization', `Bearer ${kaderToken}`).expect(403);
    await api().get('/api/kader/antrean').set('Authorization', `Bearer ${waliToken}`).expect(403);
    await api().get('/api/kader/antrean').expect(401);

    // Fajar consent menunggu → aksesTerbatas
    const waliFajarToken = await login('fajar.wali');
    const dashFajar = await api()
      .get(`/api/wali/anak/${ID.fajar}`)
      .set('Authorization', `Bearer ${waliFajarToken}`)
      .expect(200);
    expect(dashFajar.body.aksesTerbatas).toBe(true);
  });

  it('konsulen anak pagination/filter + laporan + CSV', async () => {
    const hal1 = await api()
      .get('/api/konsulen/anak?page=1&limit=5')
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(hal1.body.total).toBeGreaterThanOrEqual(10);
    expect(hal1.body.items).toHaveLength(5);
    expect(hal1.body.totalPages).toBeGreaterThanOrEqual(2);

    const hal2 = await api()
      .get('/api/konsulen/anak?page=2&limit=5')
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(hal2.body.page).toBe(2);

    const cari = await api()
      .get('/api/konsulen/anak?q=aisyah')
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(cari.body.items).toHaveLength(1);
    expect(cari.body.items[0].nama).toBe('Aisyah Putri');

    const filter = await api()
      .get('/api/konsulen/anak?alert=konsultasi&limit=20')
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(filter.body.items.every((a: { kunjunganTerakhir: { alert: string } | null }) => a.kunjunganTerakhir?.alert === 'konsultasi')).toBe(true);

    const detail = await api()
      .get(`/api/konsulen/anak/${ID.aisyah}`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(detail.body.riwayat.length).toBeGreaterThan(0);
    expect(detail.body.grafik.titik.length).toBeGreaterThan(0);

    const laporan = await api()
      .get('/api/konsulen/laporan')
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(laporan.body.totalAnak).toBeGreaterThanOrEqual(10);
    expect(laporan.body.periode).toMatch(/^\d{4}-\d{2}$/);
    expect(laporan.body.kasusTerbaru.length).toBeGreaterThan(0);

    const csv = await api()
      .get('/api/konsulen/laporan/csv')
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text.startsWith('\uFEFFnama,nik')).toBe(true);
    expect(csv.text).toContain('Aisyah Putri');

    // RBAC: kader tidak boleh akses endpoint konsulen
    await api().get('/api/konsulen/laporan').set('Authorization', `Bearer ${kaderToken}`).expect(403);
    await api().get('/api/konsulen/anak').set('Authorization', `Bearer ${kaderToken}`).expect(403);
  });
});

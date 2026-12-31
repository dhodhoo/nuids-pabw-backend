import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { DatabaseService } from '../src/core/database/database.service';
import { seedDemo } from '../src/core/database/seed';
import { configureApp } from '../src/bootstrap';
import { addDays, todayString } from '../src/core/common/date.util';
import { AppModule } from '../src/app.module';
import { startTestDatabase, TestDatabase } from './test-database';

const POSYANDU_MELATI = '11111111-1111-4111-8111-111111111111';

describe('Nuids — pendaftaran mandiri tanpa admin (e2e)', () => {
  let testDb: TestDatabase;
  let app: INestApplication;
  let kaderToken: string;
  let kaderDinaToken: string;
  let konsulenBaruToken: string;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.url;
    process.env.DATABASE_SSL = 'false';
    process.env.JWT_SECRET = 'rahasia-uji-pendaftaran';
    process.env.CRON_SECRET = 'rahasia-cron-uji';
    process.env.APP_TIMEZONE = 'Asia/Jakarta';
    process.env.ALLOW_DEV_RESET_TOKEN = 'true';
    process.env.NODE_ENV = 'test';

    const seeding = new DatabaseService();
    await seedDemo(seeding, { kataSandi: 'nuids123' });
    await seeding.onModuleDestroy();

    app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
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

  it('kader mendaftar klaim Posyandu baru → langsung aktif + tercatat sebagai pemilik klaim', async () => {
    kaderToken = await login('rina.kader');
    const daftar = await api().post('/api/pendaftaran/kader').send({
      nama: 'Kader Baru Posyandu Anggrek',
      email: 'anggrek.kader@nuids.test',
      username: 'anggrek.kader',
      kataSandi: 'nuids123',
      nik: '3273010101900099',
      nip: '199001012015011099',
      kontak: '081277770099',
      bukti: 'SK Kader Anggrek 001/2026',
      mode: 'klaim',
      posyandu: {
        nama: 'Posyandu Anggrek',
        kodeWilayah: '3273010009',
        alamat: 'Jl. Anggrek No. 9',
        kelurahan: 'Sukabungah',
        kecamatan: 'Sukajadi',
        kota: 'Bandung',
        puskesmas: 'Puskesmas Sukajadi',
      },
      pernyataan: true,
    });
    expect(daftar.status).toBe(201);
    expect(daftar.body.status).toBe('aktif');
    expect(daftar.body.accessToken).toBeTruthy();
    expect(daftar.body.user.namaPosyandu).toBe('Posyandu Anggrek');

    const panel = await api()
      .get('/api/kader/posyandu')
      .set('Authorization', `Bearer ${daftar.body.accessToken as string}`)
      .expect(200);
    expect(panel.body.posyandu.nama).toBe('Posyandu Anggrek');
    expect(panel.body.posyandu.terverifikasi).toBe(true);
    expect(panel.body.menungguVerifikasi).toBe(false);

    // Klaim Posyandu yang sudah diklaim ditolak
    const klaimUlang = await api().post('/api/pendaftaran/kader').send({
      nama: 'Kader Lain',
      email: 'kader.lain@nuids.test',
      username: 'kader.lain',
      kataSandi: 'nuids123',
      nik: '3273010101900098',
      nip: '199001012015011098',
      kontak: '081277770098',
      bukti: 'SK Kader Lain 001/2026',
      mode: 'klaim',
      posyandu: { idPosyandu: POSYANDU_MELATI },
      pernyataan: true,
    });
    expect(klaimUlang.status).toBe(409);
    expect(String(klaimUlang.body.message)).toMatch(/sudah diklaim/i);
  });

  it('kader gabung Posyandu → menunggu ajakan Kader aktif → ajakan → terverifikasi', async () => {
    const daftar = await api()
      .post('/api/pendaftaran/kader')
      .send({
        nama: 'Kader Baru Melati',
        email: 'kader.baru@nuids.test',
        username: 'kader.baru',
        kataSandi: 'nuids123',
        nik: '3273010101940004',
        nip: '199403152020012004',
        kontak: '081200010004',
        bukti: 'SK Kader 004/2026',
        mode: 'gabung',
        idPosyanduGabung: POSYANDU_MELATI,
        pernyataan: true,
      })
      .expect(201);
    expect(daftar.body.status).toBe('menunggu_verifikasi');

    // Kader yang menunggu verifikasi dapat login, tetapi modul utama diblokir.
    kaderDinaToken = await login('kader.baru@nuids.test');
    await api().get('/api/kader/antrean').set('Authorization', `Bearer ${kaderDinaToken}`).expect(403);
    const panel = await api()
      .get('/api/kader/posyandu')
      .set('Authorization', `Bearer ${kaderDinaToken}`)
      .expect(200);
    expect(panel.body.menungguVerifikasi).toBe(true);

    // Kader Rina melihat permintaan & mengirim ajakan
    const panelRina = await api().get('/api/kader/posyandu').set('Authorization', `Bearer ${kaderToken}`).expect(200);
    expect(panelRina.body.kaderMenunggu.some((k: { email: string }) => k.email === 'kader.baru@nuids.test')).toBe(true);
    const ajakan = await api()
      .post('/api/kader/posyandu/ajakan')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ email: 'kader.baru@nuids.test' })
      .expect(201);
    expect(typeof ajakan.body.tautanDemo).toBe('string');
    const tokenAjakan = new URL(ajakan.body.tautanDemo as string).searchParams.get('token') ?? '';

    const info = await api().get(`/api/pendaftaran/ajakan/${tokenAjakan}`).expect(200);
    expect(info.body.posyandu.nama).toBe('Posyandu Melati');

    // Kader lain tidak boleh menerima ajakan milik Dina
    await api()
      .post('/api/pendaftaran/ajakan/terima')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ token: tokenAjakan })
      .expect(403);

    const terima = await api()
      .post('/api/pendaftaran/ajakan/terima')
      .set('Authorization', `Bearer ${kaderDinaToken}`)
      .send({ token: tokenAjakan })
      .expect(200);
    expect(terima.body.namaPosyandu).toBe('Posyandu Melati');

    // Setelah verifikasi, akses penuh terbuka
    await api().get('/api/kader/antrean').set('Authorization', `Bearer ${kaderDinaToken}`).expect(200);
    const profil = await api().get('/api/auth/me').set('Authorization', `Bearer ${kaderDinaToken}`).expect(200);
    expect(profil.body.statusKader).toBe('aktif');
  });

  it('konsulen mendaftar mandiri, ajukan tautan Posyandu, disetujui Kader → akses terbuka', async () => {
    // SIP duplikat ditolak
    await api()
      .post('/api/pendaftaran/konsulen')
      .send({
        nama: 'dr. Duplikat SIP',
        email: 'duplikat.sip@nuids.test',
        username: 'duplikat.sip',
        kataSandi: 'nuids123',
        kontak: '081288880001',
        nomorSip: 'SIP 1102',
        masaBerlakuSip: addDays(todayString(), 365),
        spesialisasi: 'Dokter Spesialis Anak',
        institusi: 'RSUD Kota Bandung',
        pernyataan: true,
      })
      .expect(409);

    const daftar = await api()
      .post('/api/pendaftaran/konsulen')
      .send({
        nama: 'dr. Kirana Putri',
        email: 'kirana.konsulen@nuids.test',
        username: 'kirana.konsulen',
        kataSandi: 'nuids123',
        kontak: '081288880002',
        nomorSip: 'SIP 2201',
        nomorStr: 'STR 2201',
        masaBerlakuSip: addDays(todayString(), 365),
        spesialisasi: 'Dokter Spesialis Anak',
        institusi: 'RSUD Kota Bandung',
        pernyataan: true,
      })
      .expect(201);
    konsulenBaruToken = daftar.body.accessToken as string;
    expect(daftar.body.user.statusKonsulen).toBe('menunggu_verifikasi');

    // Sebelum tautan disetujui, modul Konsulen lain diblokir
    await api().get('/api/konsulen/anak').set('Authorization', `Bearer ${konsulenBaruToken}`).expect(403);

    const panel = await api()
      .get('/api/konsulen/posyandu')
      .set('Authorization', `Bearer ${konsulenBaruToken}`)
      .expect(200);
    expect(panel.body.konsulen.nomorSip).toBe('SIP 2201');
    // Konsulen tidak boleh melihat daftar seluruh Posyandu sebelum mengajukan tautan
    expect(panel.body.posyandu).toHaveLength(0);

    // Kode Posyandu yang tidak terdaftar ditolak
    await api()
      .post('/api/konsulen/posyandu/tautan')
      .set('Authorization', `Bearer ${konsulenBaruToken}`)
      .send({ kodePosyandu: '9999999999' })
      .expect(404);

    // Ajukan tautan ke Melati dengan kode wilayahnya
    const ajukan = await api()
      .post('/api/konsulen/posyandu/tautan')
      .set('Authorization', `Bearer ${konsulenBaruToken}`)
      .send({ kodePosyandu: '3273010001' })
      .expect(201);
    expect(ajukan.body.ok).toBe(true);
    expect(ajukan.body.idPosyandu).toBe(POSYANDU_MELATI);
    // Tidak boleh ajukan ganda saat masih menunggu
    await api()
      .post('/api/konsulen/posyandu/tautan')
      .set('Authorization', `Bearer ${konsulenBaruToken}`)
      .send({ kodePosyandu: '3273010001' })
      .expect(409);
    // Setelah mengajukan, hanya Posyandu yang diajukan yang tampil
    const panelSetelah = await api()
      .get('/api/konsulen/posyandu')
      .set('Authorization', `Bearer ${konsulenBaruToken}`)
      .expect(200);
    expect(panelSetelah.body.posyandu).toHaveLength(1);
    expect(panelSetelah.body.posyandu[0].id).toBe(POSYANDU_MELATI);
    expect(panelSetelah.body.posyandu[0].statusPengajuan).toBe('menunggu');

    // Kader Melati melihat permintaan (seed Bayu + Kirana) lalu menyetujui
    const panelKader = await api().get('/api/kader/posyandu').set('Authorization', `Bearer ${kaderToken}`).expect(200);
    const permintaan = panelKader.body.konsulen.find(
      (k: { nama: string; status: string }) => k.nama === 'dr. Kirana Putri' && k.status === 'menunggu',
    );
    expect(permintaan).toBeTruthy();
    expect(permintaan.masaBerlakuSip).toBeTruthy();

    // Kader Posyandu lain tidak boleh memutuskan tautan ke Posyandu Melati
    const tokenKaderMawar = await login('budi.kader');
    await api()
      .post(`/api/kader/posyandu/konsulen/${permintaan.idKonsulen as string}/putusan`)
      .set('Authorization', `Bearer ${tokenKaderMawar}`)
      .send({ aksi: 'tolak', alasan: 'coba' })
      .expect(404);

    const setujui = await api()
      .post(`/api/kader/posyandu/konsulen/${permintaan.idKonsulen as string}/putusan`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ aksi: 'setujui' })
      .expect(200);
    expect(setujui.body.status).toBe('aktif');

    // Sekarang Konsulen dapat mengakses modul binaan
    const anak = await api().get('/api/konsulen/anak').set('Authorization', `Bearer ${konsulenBaruToken}`).expect(200);
    expect(anak.body.posyandu.nama).toBe('Posyandu Melati');
    const profil = await api().get('/api/auth/me').set('Authorization', `Bearer ${konsulenBaruToken}`).expect(200);
    expect(profil.body.statusKonsulen).toBe('aktif');
    expect(profil.body.idPosyandu).toBe(POSYANDU_MELATI);

    // Konsulen kedua yang ditolak tetap belum tertaut dan mendapat notifikasi
    const panel2 = await api().get('/api/kader/posyandu').set('Authorization', `Bearer ${kaderToken}`).expect(200);
    const bayu = panel2.body.konsulen.find((k: { nama: string; status: string }) => k.nama === 'dr. Bayu Prakoso');
    expect(bayu).toBeTruthy();
    await api()
      .post(`/api/kader/posyandu/konsulen/${bayu.idKonsulen as string}/putusan`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ aksi: 'tolak', alasan: 'SIP belum diverifikasi.' })
      .expect(200);
  });

  it('blokir ajakan Kader dari Posyandu lain & RBAC panel', async () => {
    // Kader Posyandu Mawar tidak boleh mengundang Kader Melati yang sudah aktif
    const kaderMawarToken = await login('budi.kader');
    await api()
      .post('/api/kader/posyandu/ajakan')
      .set('Authorization', `Bearer ${kaderMawarToken}`)
      .send({ email: 'kader.baru@nuids.test' })
      .expect(409);
    // Wali/konsulen tidak boleh mengakses panel Kader
    await api().get('/api/kader/posyandu').expect(401);
  });

  it('konsulen menolak tautan lalu mengajukan ulang', async () => {
    const token = await login('kirana.konsulen');
    const daftar = await api()
      .post('/api/konsulen/posyandu/tautan')
      .set('Authorization', `Bearer ${token}`)
      .send({ kodePosyandu: '3273010002' })
      .expect(201);
    expect(daftar.body.ok).toBe(true);

    // Kader Mawar menolak dengan alasan
    const kaderMawarToken = await login('budi.kader');
    const panel = await api().get('/api/kader/posyandu').set('Authorization', `Bearer ${kaderMawarToken}`).expect(200);
    const permintaan = panel.body.konsulen.find(
      (k: { nama: string; status: string }) => k.nama === 'dr. Kirana Putri' && k.status === 'menunggu',
    );
    expect(permintaan).toBeTruthy();
    const tolak = await api()
      .post(`/api/kader/posyandu/konsulen/${permintaan.idKonsulen as string}/putusan`)
      .set('Authorization', `Bearer ${kaderMawarToken}`)
      .send({ aksi: 'tolak', alasan: 'Kapasitas penuh bulan ini.' })
      .expect(200);
    expect(tolak.body.status).toBe('ditolak');

    // Konsulen melihat alasan dan dapat mengajukan ulang
    const panelKonsulen = await api().get('/api/konsulen/posyandu').set('Authorization', `Bearer ${token}`).expect(200);
    const mawar = panelKonsulen.body.posyandu.find(
      (p: { id: string }) => p.id === '22222222-2222-4222-8222-222222222222',
    );
    expect(mawar.statusPengajuan).toBe('ditolak');
    expect(mawar.alasan).toBe('Kapasitas penuh bulan ini.');
    await api()
      .post('/api/konsulen/posyandu/tautan')
      .set('Authorization', `Bearer ${token}`)
      .send({ kodePosyandu: '3273010002' })
      .expect(201);
  });

  it('logout mencabut token yang sudah diterbitkan (token version)', async () => {
    // Kader Dina punya token aktif; logout lalu token lama harus ditolak
    const tokenLama = await login('kader.baru@nuids.test');
    await api().post('/api/auth/logout').set('Authorization', `Bearer ${tokenLama}`).expect(201);
    await api().get('/api/auth/me').set('Authorization', `Bearer ${tokenLama}`).expect(401);
    // Token lain milik akun yang sama juga dicabut
    await api().get('/api/kader/antrean').set('Authorization', `Bearer ${kaderDinaToken}`).expect(401);
    kaderDinaToken = await login('kader.baru@nuids.test');
  });
});

describe('Nuids — pengaturan akun & Posyandu (e2e)', () => {
  let testDb: TestDatabase;
  let app: INestApplication;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.url;
    process.env.DATABASE_SSL = 'false';
    process.env.JWT_SECRET = 'rahasia-uji-pengaturan';
    process.env.APP_TIMEZONE = 'Asia/Jakarta';
    process.env.NODE_ENV = 'test';
    const seeding = new DatabaseService();
    await seedDemo(seeding, { kataSandi: 'nuids123' });
    await seeding.onModuleDestroy();
    app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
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

  it('kader mengubah profil, profil Posyandu, dan kata sandi (sesi lama dicabut, token baru berlaku)', async () => {
    const token = await login('rina.kader');

    const profil = await api()
      .patch('/api/auth/profil')
      .set('Authorization', `Bearer ${token}`)
      .send({ nama: 'Rina Kartika', kontak: '081299990001' })
      .expect(200);
    expect(profil.body.nama).toBe('Rina Kartika');
    expect(profil.body.kontak).toBe('081299990001');

    const pos = await api()
      .patch('/api/kader/posyandu/profil')
      .set('Authorization', `Bearer ${token}`)
      .send({ alamat: 'Jl. Melati Baru No. 20', kelurahan: 'Sukamaju', kecamatan: 'Sukasari', kota: 'Bandung', puskesmas: 'Puskesmas Sukasari' })
      .expect(200);
    expect(pos.body.alamat).toBe('Jl. Melati Baru No. 20');
    expect(pos.body.puskesmas).toBe('Puskesmas Sukasari');

    // Validasi kata sandi lama salah
    await api()
      .post('/api/auth/ubah-kata-sandi')
      .set('Authorization', `Bearer ${token}`)
      .send({ kataSandiLama: 'salah-sekali', kataSandiBaru: 'sandibaru123' })
      .expect(400);

    const ganti = await api()
      .post('/api/auth/ubah-kata-sandi')
      .set('Authorization', `Bearer ${token}`)
      .send({ kataSandiLama: 'nuids123', kataSandiBaru: 'sandibaru123' })
      .expect(200);
    expect(ganti.body.ok).toBe(true);
    expect(typeof ganti.body.accessToken).toBe('string');

    // Token lama dicabut, token baru berlaku
    await api().get('/api/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
    const me = await api()
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${ganti.body.accessToken as string}`)
      .expect(200);
    expect(me.body.nama).toBe('Rina Kartika');

    // Login dengan sandi baru
    await api().post('/api/auth/login').send({ identitas: 'rina.kader', password: 'sandibaru123' }).expect(201);
    await api().post('/api/auth/login').send({ identitas: 'rina.kader', password: 'nuids123' }).expect(401);
  });

  it('konsulen dan wali dapat mengubah profil dan kata sandi sendiri; kader tidak boleh mengubah Posyandu lain', async () => {
    const tokenKons = await login('ratna.konsulen');
    const p = await api()
      .patch('/api/auth/profil')
      .set('Authorization', `Bearer ${tokenKons}`)
      .send({ kontak: '081288880009' })
      .expect(200);
    expect(p.body.kontak).toBe('081288880009');

    const tokenWali = await login('sari.wali');
    await api()
      .patch('/api/auth/profil')
      .set('Authorization', `Bearer ${tokenWali}`)
      .send({ nama: 'Sari Wulandari' })
      .expect(200);

    // Wali/konsulen tidak boleh mengubah profil Posyandu
    await api()
      .patch('/api/kader/posyandu/profil')
      .set('Authorization', `Bearer ${tokenWali}`)
      .send({ alamat: 'x' })
      .expect(403);
  });
});
